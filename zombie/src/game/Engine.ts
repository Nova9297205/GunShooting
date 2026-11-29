// ============================================================
// HostSimulation: ホスト権限のゲーム計算（探索・漁り・生還型サバイバル）
//   - 時間経過（昼夜）。強制ウェーブはなく、ゾンビは各建物・危険地帯に潜んでいる
//   - ゾンビAI：視覚（向き・距離・懐中電灯の光）と聴覚（銃声・ドア・走る足音）で
//     徘徊 → 物音を調べる → 追跡 → 見失って捜索、と状態が変わる。閉じたドアは叩き壊す
//   - 入れ物（棚・ロッカー・武器ケースなど）は数秒の「探索」で中身が見られる
//   - バックパックはスロット制。拠点の倉庫に預けたものが「持ち帰った物資」
//   ソロ・ホスト時のみ実行され、ゲストはスナップショットを受け取るだけ
// ============================================================
import type {
  Carry,
  StartInfo,
  Job,
  SiteSnap,
  VehicleSnap,
  GameEvent,
  GameResult,
  InputFrame,
  LobbyPlayer,
  ObjKind,
  ObjSnap,
  PlayerSnap,
  RescueSnap,
  RunMode,
  Slot,
  Snapshot,
  SoundKey,
  StorageState,
  TimePhase,
  ViewState,
  Weather,
  ZombieSnap,
  ZombieType,
} from '../types';
import { Tool } from '../types';
import {
  AXE,
  MELEE_STATS,
  type MeleeId,
  BENCH_RANGE,
  BASE_TX,
  BASE_TY,
  BREAKABLE_KINDS,
  BUILD_KINDS,
  BUILD_DAMAGE_MUL,
  RAINTANK_MAX,
  CHUNK,
  CHUNKS_X,
  CHUNKS_Y,
  CAMPFIRE_TILE,
  INDOOR_FLOORS,
  T_ROAD,
  CYCLE_SECONDS,
  DAY_SECONDS,
  MAP_H,
  MAP_W,
  MUZZLE,
  NIGHT_SECONDS,
  PLAYER,
  RECIPES,
  BLUEPRINTS,
  bpTierOpen,
  SAFEHOUSE,
  START_MINUTE,
  T_FENCE,
  T_SHALLOW,
  T_FLOOR,
  T_BRIDGE,
  T_WALL,
  T_WATER,
  T_WINDOW,
  TILE,
  USABLE_SLOTS,
  WORLD_H,
  WORLD_W,
  ZOMBIE,
} from './constants';
import { boatFits, lastCollided, seatPos, stepVehicle, trunkPos, VEHICLE, VKIND } from './vehicles';
import { jobReward, makeJobs, radioLevel, rewardMul } from './jobs';
import { buildDef, buildSpotError, canAfford } from './build';
import {
  addItem,
  QUALITY,
  rollQuality,
  BACKPACK_SLOTS,
  capacityOf,
  lastAddLimitedByWeight,
  loadKg,
  PACKS,
  setBagLimits,
  slotKg,
  ammoOf,
  ATTACHMENTS,
  bagValue,
  countItem,
  effectiveStats,
  emptyBag,
  freeSlots,
  ITEMS,
  type ItemId,
  isWeapon,
  removeItem,
  WEAPON_STATS,
  type WeaponId,
  heldWeapon,
} from './items';
import { angleDiff, circleOverlapsTile, moveCircle, stepMovement } from './physics';
import { CROPS, hasPerk, PERKS, type Facility, FACILITIES, MED_REGEN, SKILLS, levelOf, sanitizeProfile, skillMods, STORAGE_SIZES } from './progression';
import { NOTES } from './notes';
import { cleanMods, MODS, type ModId, modMult } from './mods';
import { TUT_ALL, TUT_BUILD, TUT_CRAFT, TUT_DANGER, TUT_DRIVE, TUT_EVERY, TUT_HORDE, TUT_JOB, TUT_PART, TUT_REWARD, TUT_SEARCH, TUT_SLEEP, TUT_STEPS, TUT_UPGRADE, TUT2_ALL, TUT2_REWARD, TUT2_STEPS } from './tutorial';
import { ACHVS, emptyRun, type RunStats } from './achievements';
import { ASK_ITEMS, makePerson, moraleMorning, moraleMul, type Person, TRAIT_NAME } from './people';
import { buildUnderground, isUnderId, type UnderLink, UNDER_ID } from './underground';
import { buildUpstairs, isUpperId, UPPER_ID } from './upstairs';
import { type Broadcast, type BcKind, dir8, fill, TEMPLATES } from './broadcasts';
import { BUFF_NAME, type BuffId, dishOf } from './food';
import { applyRegion, type Region, REGION_DESC, REGION_NAME } from './region';
import { clampRep, type Rep, raidChance, START_REP, tribute } from './factions';
import { buyLot, buyPrice, sellPrice, TRADE_ID, traderDay, traderStock } from './trade';
import { BUILD_ID_START, type DistrictKind, districtAt, directionName, EDGE_BAND, edgeDistance, generateWorld, type Location, locationAt, objIsSolid, tierAtDistance, TileWorld, type WZone, zoneAt } from './world';

interface SimPlayer extends PlayerSnap {
  queue: InputFrame[];
  /** 酸だまりのダメージ間隔 */
  acidT?: number;
  heavyTold?: boolean;
  /** 窓をひとりでよじ登っている */
  climb?: { t: number; dur: number; x: number; y: number; toX: number; toY: number } | null;
  /** 骨折が治るまでの秒数 */
  fracT?: number;
  fire: boolean;
  revive: boolean;
  tx: number;
  ty: number;
  fireCd: number;
  swingCd: number;
  warnCd: number;
  useCd: number;
  idle: number;
  reloadSlot: 'prim' | 'sec' | '';
  search: { cid: number; t: number; dur: number; x: number; y: number; loud?: boolean; noiseT?: number } | null;
  /** 足音の発生タイマー */
  stepNoiseT: number;
  /** 興奮剤の残り時間 */
  stimT: number;
  /** 汚染の警告を出した段階 */
  toxWarn: number;
  /** 汚染でせき込む（物音）タイマー */
  coughT: number;
  /** レベルアップ表示済みのレベル */
  lv: number[];
}

type ZState = 'idle' | 'investigate' | 'chase' | 'search';

interface SimZombie extends ZombieSnap {
  /** ボス（巨像）：予備動作の残り秒・突進の残り秒と向き・次の大技まで・よろめき・突進で当てた相手 */
  teleT?: number;
  chargeT?: number;
  cdx?: number;
  cdy?: number;
  bossCd?: number;
  stunT?: number;
  hitIds?: number[];
  /** 巣の女王：次に這う者を産むまで */
  queenT?: number;
  /** 酸を吐く者：次に吐けるまで */
  spitCd?: number;
  /** 最後に傷ついた時刻（再生の精鋭） */
  hurtT?: number;
  /** 突進の精鋭：次の突進まで・構えたときの相手との距離 */
  dashCd?: number;
  dashD?: number;
  kx: number;
  ky: number;
  attackCd: number;
  state: ZState;
  stateT: number;
  targetX: number;
  targetY: number;
  homeX: number;
  homeY: number;
  wanderA: number;
  wanderT: number;
  senseT: number;
  speedMul: number;
  stuckT: number;
  /** 巡回ルート（ロケーション間を移動する群れ） */
  route: { x: number; y: number }[] | null;
  routeI: number;
  /** チャンクが非アクティブになっても消さない（補給物資の護衛など） */
  keep: boolean;
  dead: boolean;
}

interface SimObj extends ObjSnap {
  regrowT: number;
}

interface SimBullet {
  id: number;
  owner: number;
  dmg: number;
  knock: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  /** 残り貫通数 */
  pierce: number;
  ap: boolean;
  /** 当たったゾンビ（同じ敵に2回当たらないように） */
  hit: number[];
  layer?: number;
  dead: boolean;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;
/** 全体の安全上限（3人がバラバラに探索しても、それぞれの周りに出せる数） */
const MAX_ZOMBIES = 400;
/** 1人のまわり（アクティブな 5×5 チャンク）に置けるゾンビの上限。先に動いた場所が全体の枠を使い切らないように */
const REGION_MAX = 140;
/** プレイヤーのいるチャンクから何チャンク先までをアクティブにするか（チェビシェフ距離） */
const ACTIVE_R = 2;
/** 天候ごとの効果：ゾンビの視覚距離・音の届く距離 */
const WEATHER_FX: Record<Weather, { sight: number; noise: number; name: string; desc: string }> = {
  clear: { sight: 1, noise: 1, name: '晴れ', desc: '' },
  fog: { sight: 0.55, noise: 1, name: '濃霧', desc: '霧で見通しが悪い。お互いに気づきにくい' },
  rain: { sight: 0.8, noise: 0.75, name: '雨', desc: '雨音が足音や銃声をかき消す' },
  storm: { sight: 0.65, noise: 0.6, name: '嵐', desc: '激しい雨と雷。音は遠くまで届かないが野外は危険' },
};
const BENCH_KINDS: ReadonlySet<ObjKind> = new Set<ObjKind>(['bench', 'wbench']);
const FIRE_KINDS: ReadonlySet<ObjKind> = new Set<ObjKind>(['campfire', 'fire']);

/** 漁れる入れ物 */
export const CONTAINER_KINDS: ReadonlySet<ObjKind> = new Set<ObjKind>(['safe', 'shelf', 'cabinet', 'locker', 'wcase', 'fridge', 'desk', 'crate', 'mcrate', 'car', 'box', 'bag', 'drop']);
/** 拠点の倉庫 */
export const STORAGE_KINDS: ReadonlySet<ObjKind> = new Set<ObjKind>(['chest', 'stash']);

/** 時刻（分）を計算：サイクル開始は 06:00 */
export function cycleToMinute(cycleT: number): number {
  if (cycleT < DAY_SECONDS) return 360 + (cycleT * 840) / DAY_SECONDS;
  return (1200 + ((cycleT - DAY_SECONDS) * 600) / NIGHT_SECONDS) % 1440;
}

// ---- 体調 ----
/** 疲労：起きている間に 1 秒あたり増える量（丸 1 日強で 60） */
const FATIGUE_RATE = 60 / (CYCLE_SECONDS * 1.1);
/** 疲労がこれを超えると狙いがぶれ、足が遅くなる */
const FATIGUE_BAD = 60;
/** 冷えがこれを超えるとスタミナの回復が落ちる・さらに上は HP が減る */
const COLD_SLOW = 50;
const COLD_HURT = 85;
const WARM_KINDS: ReadonlySet<ObjKind> = new Set<ObjKind>(['campfire', 'torch', 'stove', 'fire']);

/** ホスト側の車：運転手の最後の入力と、エンジン音の間隔 */
type SimVehicle = VehicleSnap & { inp: { mx: number; my: number } | null; noiseT: number };
const trunkId = (v: VehicleSnap) => VEHICLE.trunkBase + v.id;

/** 車の体当たりで壊せる物 */
const RAMMABLE: ReadonlySet<ObjKind> = new Set<ObjKind>(['car', 'tree', 'barrel', 'crate', 'rubble']);
const STOVE_KINDS: ReadonlySet<ObjKind> = new Set<ObjKind>(['stove']);
const BUILD_RANGE_PX = 6 * TILE + 20;

/** 大群の夜が来る日（4日ごと） */
export const isHordeDay = (day: number): boolean => day % 4 === 0;
/** 30 日モードで救助が来る日（その日の朝） */
export const RESCUE_DAY = 30;
/** 経路の流れ場を計算する距離の上限（範囲はアクティブなチャンクで決まるので、ここでは切らない。切ると遠くの感染体が一直線に門へ集まる） */
const FLOW_MAX = Infinity;
/** 1 フレームに進める流れ場の計算量（取り出すマスの数） */
const FLOW_BUDGET = 6000;
/** この日から冬：菜園が育たず、食料が見つかりにくく、外は冷え、雪に足跡が残る */
export const WINTER_DAY = 21;
/** 季節は 30 日でひとめぐり（1〜20 日目は秋、21〜30 日目は冬、31 日目から春 → また秋…）。期限なしモードで冬が終わらない詰みを防ぐ */
export const SEASON_DAYS = 30;
const seasonDay = (day: number): number => ((day - 1) % SEASON_DAYS) + 1;
/** 生存者の役割（名前・毎朝くれる物） */
const ROLE_NAME: Record<string, string> = { cook: '料理人', gunsmith: '銃職人', nurse: '看護師', scav: '回収屋' };
const ROLE_GIFT: Record<string, string> = { cook: '缶詰 2', gunsmith: '弾 15', nurse: '包帯 2（ときどき救急キット）', scav: '鉄くず 4・布 2' };
/** 巨像が地形にぶつかる大きさ（見た目と当たり判定は大きいが、大男が通れる所は通れる） */
const TITAN_BODY = 20;

/** 拠点の敷地内か（安全地帯） */
export function inBase(x: number, y: number): boolean {
  const sh = SAFEHOUSE;
  return x > sh.x * TILE && y > sh.y * TILE && x < (sh.x + sh.w) * TILE && y < (sh.y + sh.h) * TILE;
}

// ---------------- 物資テーブル [アイテム, 重み, 最小, 最大] ----------------
type LootRow = [ItemId | 'weapon' | 'attach', number, number, number];
const LOOT: Partial<Record<ObjKind, LootRow[]>> = {
  // 序盤の詰まりを減らす：棚・机・木箱・車からも少し弾と包帯が出る。食料は出すぎないように控えめ
  shelf: [['note', 0.3, 1, 1], ['machete', 0.12, 1, 1], ['pack1', 0.25, 1, 1], ['can', 4, 1, 2], ['cloth', 3, 1, 3], ['scrap', 3, 1, 3], ['bandage', 1.7, 1, 1], ['ammo9', 2.4, 5, 12], ['gunpowder', 1, 1, 1], ['valuables', 0.5, 1, 1], ['tools', 0.15, 1, 1]],
  fridge: [['can', 4.5, 1, 2], ['mre', 1, 1, 1]],
  cabinet: [['note', 0.3, 1, 1], ['bandage', 5, 1, 2], ['chem', 4, 1, 2], ['medkit', 1.2, 1, 1], ['cloth', 2, 1, 2], ['stim', 0.35, 1, 1]],
  locker: [['note', 0.35, 1, 1], ['fireaxe', 0.3, 1, 1], ['crowbar', 0.25, 1, 1], ['pack1', 0.5, 1, 1], ['pack2', 0.15, 1, 1], ['ammo9', 4, 6, 14], ['cloth', 2, 1, 3], ['bandage', 2, 1, 1], ['parts', 1, 1, 1], ['valuables', 1, 1, 1], ['shells', 1, 2, 5], ['ammo9ap', 0.6, 4, 10], ['holo', 0.2, 1, 1]],
  desk: [['note', 0.6, 1, 1], ['valuables', 3, 1, 2], ['electronics', 2, 1, 1], ['ammo9', 2.8, 4, 9], ['gunpowder', 1, 1, 2], ['chem', 1, 1, 1], ['bandage', 0.6, 1, 1]],
  crate: [['crowbar', 0.35, 1, 1], ['fireaxe', 0.12, 1, 1], ['scrap', 5, 2, 5], ['gunpowder', 3, 1, 2], ['parts', 1, 1, 1], ['cloth', 2, 1, 3], ['can', 0.8, 1, 1], ['tools', 0.35, 1, 1], ['ammo9', 1, 4, 8], ['shells', 0.5, 2, 4]],
  car: [['crowbar', 0.3, 1, 1], ['fuel', 1.6, 1, 1], ['scrap', 5, 2, 4], ['gunpowder', 2, 1, 2], ['electronics', 1.2, 1, 1], ['can', 0.8, 1, 1], ['valuables', 0.6, 1, 1], ['tools', 0.3, 1, 1], ['ammo9', 1.1, 3, 8], ['bandage', 0.7, 1, 1], ['shells', 0.4, 2, 5]],
  safe: [['valuables', 4, 1, 3], ['weapon', 2.2, 1, 1], ['attach', 2, 1, 1], ['ammo762ap', 1.5, 6, 14], ['ammo9ap', 1.5, 8, 16], ['upkit', 1.2, 1, 1], ['medkit', 1.5, 1, 1], ['stim', 1, 1, 1], ['pack2', 0.6, 1, 1], ['tools', 0.8, 1, 1]],
  wcase: [['ammo762', 4, 8, 20], ['ammo9', 3, 10, 20], ['shells', 3, 4, 8], ['weapon', 2, 1, 1], ['attach', 1.5, 1, 1], ['parts', 2, 1, 2], ['ammo762ap', 1, 5, 12], ['slug', 0.8, 3, 6]],
  mcrate: [['pack3', 0.35, 1, 1], ['pack2', 0.3, 1, 1], ['ammo762', 5, 10, 25], ['shells', 3, 6, 12], ['mre', 2, 1, 2], ['medkit', 2, 1, 1], ['parts', 3, 1, 2], ['attach', 1.2, 1, 1], ['weapon', 0.8, 1, 1], ['ammo762ap', 1.5, 6, 14], ['stim', 0.6, 1, 1], ['tools', 0.6, 1, 1]],
  box: [['can', 3, 1, 2], ['bandage', 2, 1, 1], ['ammo9', 2, 6, 10], ['cloth', 1, 1, 2]],
  drop: [['ammo762ap', 3, 10, 20], ['weapon', 2.5, 1, 1], ['attach', 3, 1, 1], ['stim', 2, 1, 2], ['medkit', 2, 1, 2], ['tools', 2, 1, 2], ['mre', 1.5, 1, 2], ['electronics', 1.5, 1, 3], ['valuables', 1.5, 1, 3]],
};

// ---------------- 地区ごとの特色（物資の出やすさ・専用品・ゾンビの構成・群れ） ----------------
type LootMul = Partial<Record<ItemId | 'weapon' | 'attach', number>>;
const DISTRICT_LOOT: Record<DistrictKind, { mul: LootMul; extra: LootRow[] }> = {
  residential: { mul: { can: 1.6, cloth: 1.6, bandage: 1.4, valuables: 1.3 }, extra: [] },
  commercial: { mul: { can: 1.7, mre: 1.4, electronics: 1.7, valuables: 1.8, chem: 1.3 }, extra: [] },
  industrial: { mul: { scrap: 2.2, parts: 2, tools: 3, gunpowder: 1.7, electronics: 1.4, can: 0.6 }, extra: [] },
  civic: { mul: { bandage: 1.5, medkit: 2.2, stim: 2, chem: 1.8, ammo9: 1.4, ammo9ap: 1.6 }, extra: [['antitox', 1.6, 1, 1], ['abx', 1.2, 1, 1]] },
  military: { mul: { ammo762: 1.6, ammo762ap: 2.2, weapon: 1.7, attach: 1.7, mre: 1.6, slug: 1.6 }, extra: [['intel', 0.9, 1, 1]] },
  forest: { mul: { shells: 2, cloth: 1.3, can: 0.6, valuables: 0.5 }, extra: [['herbs', 3.5, 1, 3]] },
  wild: { mul: { scrap: 1.5, gunpowder: 1.5, valuables: 1.3, parts: 1.2 }, extra: [] },
};
/** 地区ごとのゾンビの出やすさ（危険度ごとの基本の重みに掛ける・足す） */
const DISTRICT_ZOMBIES: Record<DistrictKind, { mul: Partial<Record<ZombieType, number>>; add: Partial<Record<ZombieType, number>>; density: number; pack: number }> = {
  residential: { mul: { walker: 1.7, runner: 1, brute: 0.6, soldier: 0.3 }, add: { screamer: 2, crawler: 6 }, density: 1.35, pack: 0.45 },
  commercial: { mul: { walker: 1, runner: 1.9, brute: 0.6, soldier: 0.4 }, add: { screamer: 9 }, density: 1.1, pack: 0.3 },
  industrial: { mul: { walker: 1, runner: 0.6, brute: 2.2, soldier: 0.5 }, add: { bloater: 13, spitter: 8 }, density: 1, pack: 0.15 },
  civic: { mul: { walker: 1, runner: 1, brute: 0.8, soldier: 1.5 }, add: { bloater: 8, screamer: 3, crawler: 5, spitter: 3 }, density: 1.1, pack: 0.2 },
  military: { mul: { walker: 0.5, runner: 0.6, brute: 1.2, soldier: 2.4 }, add: { spitter: 2 }, density: 1.2, pack: 0.2 },
  forest: { mul: { walker: 0.9, runner: 2.3, brute: 0.5, soldier: 0.3 }, add: { screamer: 2, crawler: 4 }, density: 0.7, pack: 0.1 },
  wild: { mul: { walker: 1.2, runner: 1.2, brute: 1, soldier: 0.7 }, add: { screamer: 7 }, density: 1.15, pack: 0.4 },
};
const BASE_ZOMBIE_WEIGHTS: Record<number, Partial<Record<ZombieType, number>>> = {
  1: { walker: 82, runner: 18 },
  2: { walker: 60, runner: 22, brute: 10, soldier: 8 },
  3: { walker: 12, runner: 20, brute: 18, soldier: 50 },
  4: { walker: 8, runner: 22, brute: 25, soldier: 45 },
};

/** 仲間に手渡しできる距離(px) */
export const GIVE_RANGE = 220;

/** 反動（ばらつき）の戻る速さ／溜まる上限：武器の個性 */
const HEAT_RECOVER: Record<WeaponId, number> = { pistol: 7, smg: 6.5, rifle: 3.6, shotgun: 4, hunting: 3, dmr: 4.2 };
const HEAT_MAX: Record<WeaponId, number> = { pistol: 0.2, smg: 0.24, rifle: 0.34, shotgun: 0.3, hunting: 0.3, dmr: 0.26 };

/** セーブデータ（このブラウザの localStorage に1つだけ保存） */
export interface SaveData {
  v: 1;
  savedAt: number;
  seed: number;
  day: number;
  cycleT: number;
  phase: TimePhase;
  weather: Weather;
  base: Record<Facility, number>;
  storage: StorageState;
  dropAt: number;
  nextObjId: number;
  objs: SimObj[];
  removed: number[];
  contents: [number, (Slot | null)[]][];
  players: {
    id: number;
    name: string;
    x: number;
    y: number;
    hp: number;
    maxHp: number;
    hunger: number;
    tox: number;
    status: PlayerSnap['status'];
    bag: (Slot | null)[];
    prim: Slot | null;
    sec: Slot | null;
    tool: number;
    kills: number;
    xp: number[];
    body?: { fatigue: number; cold: number; bleed: boolean; frac: number; fracT: number; pack?: ItemId; mel?: Slot; home?: { x: number; y: number }; tut?: number; job?: string; coin?: number; inf?: number; layer?: number };
  }[];
  extra?: Record<string, unknown>;
}

// ---------------- 小さな二分ヒープ（Dijkstra 用） ----------------
class MinHeap {
  private k: number[] = [];
  private v: number[] = [];
  get size() {
    return this.k.length;
  }
  push(key: number, val: number) {
    const k = this.k;
    const v = this.v;
    k.push(key);
    v.push(val);
    let i = k.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      const tk = k[p];
      k[p] = k[i];
      k[i] = tk;
      const tv = v[p];
      v[p] = v[i];
      v[i] = tv;
      i = p;
    }
  }
  pop(): [number, number] {
    const k = this.k;
    const v = this.v;
    const top: [number, number] = [k[0], v[0]];
    const lk = k.pop()!;
    const lv = v.pop()!;
    if (k.length > 0) {
      k[0] = lk;
      v[0] = lv;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        const tk = k[m];
        k[m] = k[i];
        k[i] = tk;
        const tv = v[m];
        v[m] = v[i];
        v[i] = tv;
        i = m;
      }
    }
    return top;
  }
}

const NEIGHBORS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

export class HostSimulation {
  readonly seed: number;
  world: TileWorld<SimObj>;
  players: SimPlayer[] = [];
  zombies: SimZombie[] = [];
  bullets: SimBullet[] = [];
  /** 入れ物の中身（初めて探索したときに生成） */
  contents = new Map<number, (Slot | null)[]>();
  storage: StorageState = { ver: 1, shared: emptyBag(STORAGE_SIZES[0].shared), personal: {} };
  /** 拠点設備のレベル */
  base: Record<Facility, number> & { crop?: number } = { bench: 1, storage: 0, med: 0, supply: 0, garden: 0, coop: 0, water: 0, housing: 0, crop: 0 };
  /** 大群の夜（3日ごと）：拠点の柵も安全ではなくなる */
  hordeNight = false;
  private hordeWaves = 0;
  private hordeT = 0;
  private hordeReward = false;
  /** 昼の 13:00 に天候が変わることがある（長い昼が単調にならないように） */
  private noonRolled = false;
  private barricadeWarnT = -99;
  // ---- 無線の依頼 ----
  jobs: Job[] = [];
  private jobSeq = 1;
  radioDone = 0;
  private jobCheckT = 0;
  // ---- 車両 ----
  vehicles: SimVehicle[] = [];
  private vehSeq = 1;
  weather: Weather = 'clear';
  /** 天候の強さ（0..1 でなめらかに切り替わる） */
  wx = 0;
  private nextWeather: Weather = 'clear';
  /** 補給物資（空中投下） */
  dropObj: number | null = null;
  private dropAt = -1;

  day = 1;
  cycleT: number;
  phase: TimePhase = 'day';
  time = 0;
  tick = 0;
  result: GameResult | null = null;
  gameOver = false;

  events: GameEvent[] = [];
  private changed = new Set<number>();
  private removed: number[] = [];
  /** 開始時から変化したオブジェクト・取り除かれたオブジェクト（セーブ・再接続でワールドを再現する） */
  private everChanged = new Set<number>();
  private everRemoved = new Set<number>();
  private nextId = 1;
  private nextObjId = BUILD_ID_START;
  // Float64 で保持する（Float32 だとヒープのキーとの丸め誤差で同じノードが何度も再投入され、計算が爆発する）
  private flow: Float64Array = new Float64Array(MAP_W * MAP_H);
  private flowTimer = 0;
  private spawnTimer = 5;
  private lastStorageSent = -1;
  private pingCd = new Map<number, number>();
  // ---- チャンク管理 ----
  /** アクティブなチャンク（プレイヤーの周辺）。ここだけゾンビの出現・AI・経路計算を行う */
  chunkActive = new Uint8Array(CHUNKS_X * CHUNKS_Y);
  /** 最後にゾンビを配置した時刻（短時間の出入りで湧き直さない） */
  private chunkSeeded = new Float64Array(CHUNKS_X * CHUNKS_Y).fill(-1e9);
  private chunkTimer = 0;
  private flowCost = new Float64Array(MAP_W * MAP_H);
  /** 統計（テスト・デバッグ用） */
  stats = { activations: 0, deactivations: 0, despawned: 0, active: 0 };

  constructor(lobby: LobbyPlayer[], seed: number, opts: { region?: Region; chapter?: number } = {}) {
    this.seed = seed;
    this.region = opts.region ?? 'home';
    this.chapter = opts.chapter ?? 1;
    const gen = generateWorld(seed);
    this.world = new TileWorld<SimObj>(gen.terrain);
    for (const o of gen.objs) this.world.setObj({ ...o, regrowT: 0 });
    this.world.locations = gen.locations;
    this.world.buildings = gen.buildings;
    this.world.landmarks = gen.landmarks;
    this.world.districts = gen.districts;
    this.world.features = gen.features;
    this.world.vec = gen.vec;
    // 第 2 章の地域：地形を作り変える（ゲストも同じ）
    for (const o of applyRegion(this.world as unknown as TileWorld, seed, this.region)) this.world.setObj({ ...o, regrowT: 0 } as SimObj);
    // 地下：シードから同じ形（ゲストも作る）。地上にマンホール・駅の階段を置く
    {
      const ug = buildUnderground(seed, this.world as unknown as TileWorld);
      this.under = ug.world as unknown as TileWorld<SimObj>;
      for (const o of this.under.objects.values()) o.regrowT = 0;
      for (const t of ug.tops) this.world.setObj({ ...t, regrowT: 0 });
      this.ulinks = ug.links;
      const up = buildUpstairs(seed, this.world as unknown as TileWorld);
      this.upper = up.world as unknown as TileWorld<SimObj>;
      for (const o of this.upper.objects.values()) o.regrowT = 0;
      for (const t of up.tops) this.world.setObj({ ...t, regrowT: 0 });
    }
    this.cycleT = ((START_MINUTE - 360) * DAY_SECONDS) / 840;

    lobby.forEach((lp, i) => this.joinPlayer(lp, (i / Math.max(1, lobby.length)) * Math.PI * 2));
    this.updateChunks(true);
    this.spawnPatrols(3);
    this.dropAt = DAY_SECONDS * (0.08 + Math.random() * 0.2);
    this.newJobs(true);
    this.spawnVehicles();
    this.setupBase(lobby.length);
    // 最初の夜にすぐ何か建てられるよう、倉庫に少しだけ材料（焚き火・たいまつ・釘の罠が 1 つずつ作れる程度）
    addItem(this.storage.shared, 'scrap', 8);
    addItem(this.storage.shared, 'cloth', 4);
    this.newSites(true);
    this.newRescueSites();
    this.dayTip();
    // 初日の天候はランダム（霧で始まることもある）
    if (Math.random() < 0.3) this.setWeather(Math.random() < 0.5 ? 'fog' : 'rain', true);
    this.events.push({ k: 'banner', t: 'DAY 1', s: '建物を漁って物資を集め、生きて拠点に持ち帰れ', c: '#e0cfa8', snd: 'day' });
  }

  /** スキルを反映（最大スタミナ・回復速度） */
  private applySkills(p: SimPlayer): void {
    const m = skillMods(p.xp);
    p.stmMax = m.staminaMax + (hasPerk(p.xp, 'wind') ? 15 : 0);
    const baseHp = this.mods?.has('glass') ? 70 : PLAYER.maxHp;
    if (hasPerk(p.xp, 'tough') && p.maxHp < baseHp + 20) p.maxHp = baseHp + 20;
    p.stmRegen = m.staminaRegenMul * (p.stimT > 0 ? 1.8 : 1) * ((p.rested ?? 0) > 0 ? 1.35 : 1) * ((p.cold ?? 0) >= COLD_SLOW ? 0.6 : 1);
  }

  /** スキル経験値を加える（レベルが上がったら知らせる） */
  private gainXp(p: SimPlayer, i: number, n: number): void {
    p.xp[i] = Math.min(1e6, p.xp[i] + n);
    const lv = levelOf(p.xp[i]);
    if (lv > (p.lv[i] ?? 0)) {
      p.lv[i] = lv;
      this.applySkills(p);
      this.events.push({ k: 'feed', cat: 'up', t: `${p.name}：${SKILLS[i].name} Lv${lv}（${SKILLS[i].desc}）`, c: '#c9e08a', id: p.id, snd: 'level' });
      this.pop(p, `${SKILLS[i].name} Lv${lv}!`, '#c9e08a');
      for (const pk of PERKS) if (pk.skill === i && pk.lv === lv) this.events.push({ k: 'banner', t: `特典「${pk.name}」を獲得`, s: `${p.name}：${pk.desc}`, c: '#c9e08a', snd: 'level' });
    }
  }

  /** 職業の持ち物（始めたときだけ） */
  private jobKit(p: SimPlayer): void {
    const add = (id: ItemId, n: number) => addItem(p.bag, id, n);
    if (p.job === 'medic') {
      add('medkit', 1);
      add('bandage', 2);
    } else if (p.job === 'mechanic') {
      add('tools', 1);
      add('scrap', 6);
    } else if (p.job === 'hunter') {
      p.prim = { id: 'hunting', n: 1, w: { mag: WEAPON_STATS.hunting.magSize } };
      add('ammo762', 10);
    } else if (p.job === 'soldier') {
      add('ammo9', 30);
      add('ammo762', 20);
    } else if (p.job === 'engineer') {
      add('electronics', 2);
      add('scrap', 8);
    } else if (p.job === 'cook') add('can', 3);
  }

  private giveStarterKit(p: SimPlayer): void {
    p.sec = { id: 'pistol', n: 1, w: { mag: WEAPON_STATS.pistol.magSize } };
    p.prim = null;
    p.bag = emptyBag();
    addItem(p.bag, 'ammo9', 30);
    addItem(p.bag, 'bandage', 2);
    addItem(p.bag, 'can', 1);
    p.tool = Tool.Secondary;
  }

  // ======================== 外部API ========================

  /** 開発用：任意のオブジェクトを設置（監査スクリプト用） */
  debugPlace(kind: ObjKind, tx: number, ty: number): void {
    if (!this.world.inBounds(tx, ty) || this.world.solid(tx, ty) || this.world.objAt(tx, ty)) return;
    const o: SimObj = { id: this.nextObjId++, kind, tx, ty, hp: 1, maxHp: 1, ready: 1, regrowT: 0 };
    this.world.setObj(o);
    this.changed.add(o.id);
  }

  /** 開発用：アイテムを渡す */
  debugGive(playerId: number, id: ItemId, n: number): void {
    const p = this.players.find((pl) => pl.id === playerId);
    if (p) addItem(p.bag, id, n, isWeapon(id) ? { mag: WEAPON_STATS[id].magSize } : undefined);
  }

  queueInput(playerId: number, f: InputFrame): void {
    const p = this.players.find((pl) => pl.id === playerId);
    if (!p) return;
    p.queue.push(f);
    if (p.queue.length > 120) p.queue.splice(0, p.queue.length - 120);
  }

  removePlayer(playerId: number): void {
    this.players = this.players.filter((p) => p.id !== playerId);
  }

  /** 通信が切れた仲間：キャラクターは残し、再接続を待つ（その間は狙われず、空腹なども進まない） */
  setAway(playerId: number, away: boolean): void {
    const p = this.players.find((q) => q.id === playerId);
    if (!p || !!p.away === away) return;
    p.away = away;
    p.queue.length = 0;
    p.fire = false;
    p.revive = false;
    this.events.push({ k: 'feed', cat: 'ally', t: away ? `${p.name} の通信が切れた（再接続を待っています）` : `${p.name} が再接続した`, c: away ? '#c9a050' : '#9fc48a' });
  }

  /** 開始時からのワールドの変化すべて（途中から参加するゲスト・続きから用） */
  fullWorldDiff(): { objs: ObjSnap[]; removed: number[] } {
    // 未送信の差分も含める（ただし消費はしない：他のゲストへ送るぶんが消えないように）
    const removed = new Set([...this.everRemoved, ...this.removed]);
    const objs: ObjSnap[] = [];
    for (const id of new Set([...this.everChanged, ...this.changed])) {
      const o = this.objGet(id);
      if (o && !removed.has(id)) objs.push(toObjSnap(o));
    }
    return { objs, removed: [...removed] };
  }

  /** セーブデータ（ソロ・ホスト）。ゾンビは保存しない（チャンクに近づくと湧き直す） */
  toSave(): SaveData {
    const removedNow = new Set([...this.everRemoved, ...this.removed]);
    const objs: SimObj[] = [];
    for (const id of new Set([...this.everChanged, ...this.changed])) {
      const o = this.objGet(id);
      if (o && !removedNow.has(id)) objs.push({ ...o });
    }
    return {
      v: 1,
      savedAt: Date.now(),
      seed: this.seed,
      day: this.day,
      cycleT: this.cycleT,
      phase: this.phase,
      weather: this.weather,
      base: { ...this.base },
      storage: this.storage,
      dropAt: this.dropAt,
      nextObjId: this.nextObjId,
      objs,
      removed: [...removedNow],
      contents: [...this.contents.entries()],
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        x: p.x,
        y: p.y,
        hp: p.hp,
        maxHp: p.maxHp,
        hunger: p.hunger,
        tox: p.tox,
        status: p.status,
        bag: p.bag,
        prim: p.prim,
        sec: p.sec,
        tool: p.tool,
        kills: p.kills,
        xp: p.xp,
        body: { fatigue: p.fatigue ?? 0, cold: p.cold ?? 0, bleed: !!p.bleed, frac: p.frac ?? 0, fracT: p.fracT ?? 0, pack: p.pack, mel: p.mel, home: p.home, tut: p.tut ?? 0, job: p.job, coin: p.coin ?? 0, inf: p.inf ?? 0, layer: p.layer ?? 0 },
      })),
      extra: this.saveExtra(),
    };
  }

  /** 追加の保存項目（拡張用） */
  protected saveExtra(): Record<string, unknown> {
    return { heatUntil: this.heatUntil, region: this.region, chapter: this.chapter, scen: this.scen, scenName: this.scenName, journal: this.journal, known: [...this.known], bcs: this.bcs, bcSeq: this.bcSeq, bcObj: this.bcObj, cure: this.cure, zones: this.world.zones, zoneSeq: this.zoneSeq, people: this.people, morale: this.morale, rep: this.rep, raid: this.raid, trader: this.trader, tstock: this.trader ? this.contents.get(TRADE_ID) : undefined, ach: { run: this.run, got: [...this.achGot], codex: [...this.codexGot] }, titansKilled: this.titansKilled, weekly: this.weekly, mods: [...this.mods], locks: [...this.locks.entries()].map(([k, v]) => [k, v.levers]), survivors: this.survivors, notesRead: this.notesRead, runMode: this.runMode, rescue: this.rescue, rsites: this.rsites, sites: this.sites, siteSeq: this.siteSeq, jobs: this.jobs, jobSeq: this.jobSeq, radioDone: this.radioDone, vehicles: this.vehicles.map((v) => ({ ...v, seats: v.seats.map(() => -1), inp: null, spd: 0 })), vehSeq: this.vehSeq };
  }

  /** セーブから再開：同じシードで世界を作り直し、変化と状態を戻す。ロビーの各スロットに保存された人を割り当てる */
  static fromSave(lobby: LobbyPlayer[], data: SaveData): HostSimulation {
    const rg = data.extra as { region?: Region; chapter?: number } | undefined;
    const sim = new HostSimulation(lobby, data.seed, { region: rg?.region, chapter: rg?.chapter });
    sim.events = [];
    const rx = data.extra as { rsites?: (SiteSnap & { guards: boolean })[]; rescue?: { stage: number; parts: number; day: number }; runMode?: RunMode } | undefined;
    if (rx?.rsites) {
      // 生成し直したときの通信塔の箱は捨て、保存してあった物を使う
      for (const st of sim.rsites) {
        for (const id of st.levers ?? []) sim.world.removeObj(id);
        sim.world.removeObj(st.crate);
        sim.contents.delete(st.crate);
        sim.changed.delete(st.crate);
      }
      sim.rsites = rx.rsites.map((x) => ({ ...x, guards: false }));
    }
    // 古いセーブは「期限なし」。通信塔は新しく置いたものを使う
    sim.runMode = rx?.runMode ?? 'endless';
    if (rx?.rescue) sim.rescue = { ...rx.rescue };
    sim.notesRead = (data.extra as { notesRead?: number } | undefined)?.notesRead ?? 0;
    sim.mods = new Set(cleanMods((data.extra as { mods?: unknown } | undefined)?.mods));
    sim.weekly = (data.extra as { weekly?: string } | undefined)?.weekly ?? '';
    sim.titansKilled = (data.extra as { titansKilled?: number } | undefined)?.titansKilled ?? 0;
    {
      sim.scen = (data.extra as { scen?: HostSimulation['scen'] } | undefined)?.scen ?? null;
      sim.scenName = (data.extra as { scenName?: string } | undefined)?.scenName ?? '';
      sim.heatUntil = (data.extra as { heatUntil?: number } | undefined)?.heatUntil ?? 0;
      sim.journal = (data.extra as { journal?: { day: number; lines: string[] }[] } | undefined)?.journal ?? [];
      sim.known = new Set((data.extra as { known?: string[] } | undefined)?.known ?? []);
      const bx = data.extra as { bcs?: Broadcast[]; bcSeq?: number; bcObj?: number } | undefined;
      sim.bcs = bx?.bcs ?? [];
      sim.bcSeq = bx?.bcSeq ?? 0;
      sim.bcObj = bx?.bcObj ?? 0;
    }
    const cx2 = (data.extra as { cure?: { lab: boolean; made: boolean } } | undefined)?.cure;
    if (cx2) sim.cure = { ...cx2 };
    const zx = data.extra as { zones?: WZone[]; zoneSeq?: number } | undefined;
    sim.world.zones = zx?.zones ?? [];
    sim.zoneSeq = zx?.zoneSeq ?? 1;
    const fx = data.extra as { rep?: Rep; raid?: { stage: 'demand' | 'coming'; amount: number; t: number } | null } | undefined;
    if (fx?.rep) sim.rep = { ...START_REP, ...fx.rep };
    if (fx?.raid?.stage === 'demand') sim.raid = fx.raid;
    const tx = data.extra as { trader?: { x: number; y: number } | null; tstock?: (Slot | null)[] } | undefined;
    if (tx?.trader && tx.tstock) {
      sim.trader = tx.trader;
      sim.contents.set(TRADE_ID, tx.tstock);
    }
    const ach = (data.extra as { ach?: { run?: Partial<RunStats>; got?: string[]; codex?: string[] } } | undefined)?.ach;
    if (ach) {
      sim.run = { ...emptyRun(), ...(ach.run ?? {}) };
      sim.achGot = new Set(ach.got ?? []);
      sim.codexGot = new Set(ach.codex ?? []);
    }
    sim.survivors = (data.extra as { survivors?: string[] } | undefined)?.survivors ?? [];
    {
      const px = data.extra as { people?: Person[]; morale?: number } | undefined;
      sim.people = px?.people ?? [];
      // 古いセーブ：生存者に名前・性格を付け直す
      for (let i = sim.people.length; i < sim.survivors.length; i++) sim.people.push(makePerson(sim.survivors[i], sim.people));
      sim.people.length = sim.survivors.length;
      sim.morale = px?.morale ?? 60;
    }
    const lk = (data.extra as { locks?: [number, number[]][] } | undefined)?.locks;
    if (lk) sim.locks = new Map(lk.map(([k, v]) => [k, { levers: v, pulled: new Map() }]));
    for (const id of data.removed) {
      if (isUnderId(id)) sim.under.removeObj(id);
      if (isUpperId(id)) sim.upper.removeObj(id);
      sim.world.removeObj(id);
      sim.everRemoved.add(id);
    }
    for (const o of data.objs) {
      if (isUnderId(o.id) && (sim.under.objects.has(o.id) || o.id - UNDER_ID >= 5000)) sim.under.setObj({ ...o });
      else if (isUpperId(o.id) && (sim.upper.objects.has(o.id) || o.id - UPPER_ID >= 5000)) sim.upper.setObj({ ...o });
      else sim.world.setObj({ ...o });
      sim.everChanged.add(o.id);
    }
    sim.contents = new Map(data.contents);
    sim.day = data.day;
    sim.cycleT = data.cycleT;
    sim.phase = data.phase;
    sim.base = { ...sim.base, ...data.base };
    sim.storage = data.storage;
    sim.storage.ver = (sim.storage.ver ?? 1) + 1;
    sim.dropAt = data.dropAt;
    const ex = data.extra as { sites?: (SiteSnap & { guards: boolean })[]; siteSeq?: number; jobs?: Job[]; jobSeq?: number; radioDone?: number; vehicles?: SimVehicle[]; vehSeq?: number } | undefined;
    if (ex?.sites) {
      sim.sites = ex.sites.map((x) => ({ ...x, guards: false }));
      sim.siteSeq = ex.siteSeq ?? sim.siteSeq;
    }
    if (ex?.vehicles) {
      sim.vehicles = ex.vehicles;
      sim.vehSeq = ex.vehSeq ?? sim.vehSeq;
    }
    if (ex?.jobs) {
      sim.jobs = ex.jobs;
      sim.jobSeq = ex.jobSeq ?? sim.jobSeq;
      sim.radioDone = ex.radioDone ?? 0;
    }
    sim.nextObjId = Math.max(sim.nextObjId, data.nextObjId);
    // 夜に保存していたら、動いている発電機の電気を戻す（燃料は減らさない）
    if (sim.phase === 'night') sim.powerUp();
    sim.setWeather(data.weather, true);
    for (const p of sim.players) {
      const s = data.players.find((q) => q.id === p.id);
      if (!s) continue;
      Object.assign(p, { x: s.x, y: s.y, hp: s.hp, maxHp: s.maxHp, hunger: s.hunger, tox: s.tox, bag: s.bag, prim: s.prim, sec: s.sec, tool: s.tool, kills: s.kills });
      p.xp = p.xp.map((v, i) => Math.max(v, s.xp[i] ?? 0));
      p.tut = TUT_EVERY;
      if (s.body) Object.assign(p, { tut: TUT_EVERY, ...s.body });
      p.lv = p.xp.map(levelOf);
      sim.applySkills(p);
      // ダウン・戦闘不能のまま保存されていたら、拠点で起き上がった状態から
      if (s.status !== 'alive') {
        p.status = 'alive';
        p.hp = p.maxHp * 0.6;
        p.x = (CAMPFIRE_TILE.x + 0.5) * TILE - 50;
        p.y = (CAMPFIRE_TILE.y + 0.5) * TILE - 30;
      }
      if (!sim.storage.personal[p.id]) sim.storage.personal[p.id] = emptyBag(STORAGE_SIZES[sim.base.storage]?.personal ?? STORAGE_SIZES[0].personal);
    }
    // 拠点の周りにいたゾンビは消して、保存された位置の周りから湧き直す
    sim.zombies = [];
    sim.chunkActive.fill(0);
    sim.chunkSeeded.fill(-1e9);
    sim.updateChunks(true);
    sim.events.push({ k: 'banner', t: `DAY ${sim.day}`, s: '前回の続きから。物資を集めて生き延びろ', c: '#e0cfa8', snd: 'day' });
    return sim;
  }

  drainEvents(): GameEvent[] {
    const e = this.events;
    this.events = [];
    // 1 日の振り返り：その日の大きな出来事を拾っておく
    for (const ev of e) {
      let t: string | null = null;
      if (ev.k === 'banner' && !ev.t.startsWith('DAY ')) t = ev.t;
      else if (ev.k === 'feed' && (ev.cat === 'up' || ev.cat === 'loot') && !ev.t.startsWith('✓')) t = ev.t.replace(/（[^）]*）$/, '');
      else if (ev.k === 'job') t = ev.t;
      if (t && this.dayLog.events.length < 8 && !this.dayLog.events.includes(t)) this.dayLog.events.push(t.length > 60 ? t.slice(0, 58) + '…' : t);
    }
    return e;
  }

  /** 1 日の振り返り（毎朝、前の日の分をまとめて出す） */
  dayLog = { kills: 0, searched: 0, built: 0, crafted: 0, walked: 0, events: [] as string[] };
  journal: { day: number; lines: string[] }[] = [];
  private writeDiary(): void {
    const d = this.dayLog;
    const day = this.day - 1;
    if (day < 1) return;
    const lines = [
      `倒した感染体 ${d.kills} 体・漁った入れ物 ${d.searched}・歩いた距離 ${Math.round(d.walked / TILE)}m${d.built ? `・建てた物 ${d.built}` : ''}${d.crafted ? `・作った物 ${d.crafted}` : ''}`,
      ...d.events.slice(0, 6),
    ];
    if (!d.events.length) lines.push(d.kills > 30 ? '長い一日だった。弾の残りが気になる' : d.searched > 10 ? '物資を集めて回った一日' : '静かな一日だった');
    this.journal.push({ day, lines });
    if (this.journal.length > 90) this.journal.shift();
    this.events.push({ k: 'diary', day, lines });
    this.dayLog = { kills: 0, searched: 0, built: 0, crafted: 0, walked: 0, events: [] };
  }

  minute(): number {
    return cycleToMinute(this.cycleT);
  }

  // ======================== 睡眠（拠点のベッド） ========================

  /** 夜（20:00〜05:00）に拠点のベッドで眠る。全員が眠ると朝 6:00 まで時間が進む */
  private trySleep(p: SimPlayer, bed?: SimObj): void {
    if (p.status !== 'alive') return;
    const m = this.minute();
    if (!(m >= 20 * 60 || m < 5 * 60)) return this.pop(p, '眠れるのは夜（20:00〜05:00）だけ', '#cccccc');
    if (this.hordeNight) return this.pop(p, '大群の夜は眠れない！', '#e0583e');
    if (p.bleed) return this.pop(p, '出血を止めてから眠ろう（包帯）', '#e0583e');
    if (this.zombies.some((z) => !z.dead && z.state === 'chase' && Math.hypot(z.x - p.x, z.y - p.y) < 700)) return this.pop(p, '近くに敵がいて眠れない', '#e0583e');
    p.sleeping = true;
    this.tutMark(p, TUT_SLEEP);
    // 眠った寝床が、戦闘不能から朝に戻る場所
    if (bed) {
      const free = [[0, 1], [1, 0], [-1, 0], [0, -1]].find(([dx, dy]) => !this.world.solid(bed.tx + dx, bed.ty + dy));
      if (free) p.home = { x: (bed.tx + free[0] + 0.5) * TILE, y: (bed.ty + free[1] + 0.5) * TILE };
    }
    p.search = null;
    p.viewing = 0;
    p.storage = 0;
    const others = this.players.filter((q) => q.status === 'alive' && !q.away);
    const n = others.filter((q) => q.sleeping).length;
    this.pop(p, '眠りについた…（動くと起きる）', '#aab4c8');
    if (others.length > 1) this.events.push({ k: 'feed', cat: 'ally', t: `${p.name} が眠った（${n}/${others.length}）— 全員が拠点のベッドで眠ると朝になる`, c: '#aab4c8' });
  }

  private wake(p: SimPlayer, msg: string): void {
    if (!p.sleeping) return;
    p.sleeping = false;
    this.pop(p, msg, '#aab4c8');
  }

  /** 全員（生きていて通信中の人）が眠っていたら朝まで飛ばす。ダウンした仲間がいるときは飛ばさない */
  private updateSleep(): void {
    if (this.phase !== 'night') {
      for (const p of this.players) if (p.sleeping) p.sleeping = false;
      return;
    }
    const awake = this.players.filter((p) => !p.away && p.status !== 'dead');
    if (!awake.length || awake.some((p) => p.status !== 'alive' || !p.sleeping)) return;
    // 朝まで眠った：残りの夜の時間ぶん、空腹は（ゆっくり）進み、体は回復する
    const skip = Math.max(0, CYCLE_SECONDS - this.cycleT);
    for (const p of awake) {
      p.hunger = Math.max(5, p.hunger - (100 / PLAYER.hungerSeconds) * skip * 0.35);
      p.hp = p.maxHp;
      p.tox = Math.max(0, p.tox - 40);
      if (p.inf) p.inf = Math.max(0, p.inf - 15);
      p.rested = 480;
      p.fatigue = 0;
      p.cold = 0;
      if (p.frac === 2) p.frac = 0;
      p.sleeping = false;
      this.applySkills(p);
      p.stamina = p.stmMax ?? PLAYER.maxStamina;
    }
    // 入れ物の補充時間も進める
    for (const o of this.world.objects.values()) if (o.regrowT > 0) o.regrowT = Math.max(0.01, o.regrowT - skip);
    // 夜のあいだに拠点の周りをうろついていた雑魚は消える（朝の見張りは静か）
    for (const z of this.zombies) if (!z.keep && z.state !== 'chase' && Math.hypot(z.x - BASE_TX * TILE, z.y - BASE_TY * TILE) < 1200) z.dead = true;
    this.cycleT = CYCLE_SECONDS - 0.001;
    this.events.push({ k: 'sleep' });
    this.events.push({ k: 'feed', cat: 'up', t: '朝まで眠った — HP全快・汚染が抜け、しばらく「休息済み」（スタミナ回復↑・空腹の減り↓）', c: '#c9e08a', snd: 'day' });
  }

  private duskWarnedDay = 0;
  /** 夕方（18:30）に、拠点の外にいる人へ帰還の判断材料を知らせる */
  /** 毎朝のひとこと：その日に試すと良いこと（最初の 1 週間で、すべての遊びに触れられるように） */
  private dayTip(): void {
    const car = this.vehicles[0];
    const carDir = car ? `${directionName(car.x / TILE, car.y / TILE)} ${Math.round(Math.hypot(car.x / TILE - BASE_TX, car.y / TILE - BASE_TY))}m の所` : '近く';
    const tips: Record<number, string> = {
      1: '右上の「はじめの一日」を順にこなそう。日が暮れる前（18:00ごろ）には拠点へ戻ること',
      2: `拠点の${carDir}に壊れたピックアップがある。鉄くず6・武器パーツ2で直すと、遠くの依頼も楽になる`,
      3: '作業台を Lv2 にすると鉄板バリケードが建てられる。明日の夜は大群が来る — 門を塞いで備えよう',
      4: '今夜は大群の夜。門（4か所）をバリケードで塞ぎ、釘の罠を内側に。攻撃された所は [F] で修理',
      5: '無線の信頼度が Lv3 になると、遠くの依頼がもう1件届く。車のトランクで大量に持ち帰ろう',
      6: '雨の日はコート（布6）があると冷えにくい。雨水タンクで水を貯めて、シチューで休息済みに',
      7: '1週間生き延びた。遠くの★4の地区（軍用地・病院）で、良い武器と装備を探そう',
      8: 'マンホール（地図 [B] の灰色の点）から下水道へ降りられる。地上の感染体に見つからず近道できるが、下水のガスで汚染が上がる',
      9: '病院・倉庫などには 2 階がある（1 階の ▲ 階段）。感染体は階段を上がれないので、休むのにも使える',
      10: '「謎の放送」の場所は地図に出ない。手がかりの文（救助パネルの下・地図 [B] の左下）から探そう',
      11: 'かまどで料理を作ると、夜目・身軽・体ぽかぽかなどの効果がつく。材料は作業台 [C] の「クラフト・料理」で',
      12: '設計図を読む（[X]/右クリック）とレシピを覚える。仲間と共有され、研究が進むと上の段階が開く',
      13: '拠点強化で鶏小屋・浄水器を建てると、冬でも食べ物と水が届く。生存者の住居で仲間を増やせる',
      14: this.runMode === 'endless' ? '期限なしモードは DAY 30 から感染体が進化し、巣の女王が来る。今のうちに拠点を固めよう' : '救助まであと半分。無線の部品は集まったか？ 地図の金色の◆を確かめよう',
    };
    const t = tips[this.day];
    if (t) this.events.push({ k: 'feed', cat: 'info', t: `DAY ${this.day}：${t}`, c: '#cfe8f6' });
  }

  private updateReturnAdvice(): void {
    const m = this.minute();
    if (m < 18 * 60 || m > 20 * 60 || this.duskWarnedDay === this.day) return;
    this.duskWarnedDay = this.day;
    for (const p of this.players) {
      if (p.status !== 'alive' || inBase(p.x, p.y)) continue;
      const d = Math.round(Math.hypot(p.x / TILE - BASE_TX, p.y / TILE - BASE_TY));
      const secs = Math.round((d * TILE) / PLAYER.speed);
      const horde = this.hordeDay(this.day);
      this.events.push({ k: 'feed', cat: 'danger', t: `${horde ? '今夜は大群の夜！ ' : ''}日没まで約2時間：拠点まで ${d}m（走って約${secs}秒）。${horde ? '拠点の柵も破られる。弾と回復を備えて戻れ' : '夜は感染体が速く、多くなる'}`, c: horde ? '#e0583e' : '#e0a33a', id: p.id, snd: 'alarm' });
    }
  }

  /** 開始時に送るオブジェクト：ゲストはシードから同じ世界を再生成するので、生成直後から変化したものだけ（通常は空） */
  initialObjs(): ObjSnap[] {
    const changed: ObjSnap[] = [];
    for (const id of this.changed) {
      const o = this.objGet(id);
      if (o) changed.push(toObjSnap(o));
    }
    return changed;
  }

  takeObjDelta(): { objs: ObjSnap[]; removed: number[] } {
    const objs: ObjSnap[] = [];
    for (const id of this.changed) this.everChanged.add(id);
    for (const id of this.removed) {
      this.everRemoved.add(id);
      this.everChanged.delete(id);
    }
    for (const id of this.changed) {
      const o = this.objGet(id);
      if (o) objs.push(toObjSnap(o));
    }
    const removed = this.removed;
    this.changed.clear();
    this.removed = [];
    return { objs, removed };
  }

  view(withStorage = true): ViewState {
    const cont: Record<number, (Slot | null)[]> = {};
    for (const p of this.players) if (p.viewing) cont[p.viewing] = this.contents.get(p.viewing) ?? [];
    return {
      time: r2(this.time),
      tick: this.tick,
      day: this.day,
      minute: Math.floor(this.minute()),
      phase: this.phase,
      cont,
      ...(withStorage ? { storage: this.storage } : {}),
      weather: this.weather,
      wx: r2(this.wx),
      ...(this.hordeNight ? { horde: true } : {}),
      base: this.base,
      drop: this.dropPos(),
      jobs: this.jobs,
      sites: [...this.sites, ...this.rsites].map((x) => ({ id: x.id, kind: x.kind, name: x.name, tx: x.tx, ty: x.ty, crate: x.crate, ...(x.done ? { done: true } : {}) })),
      rescue: this.rescueSnap(),
      rep: this.rep,
      ...(this.known.size ? { bp: [...this.known] } : {}),
      ...(this.bcs.length ? { bc: this.bcs.slice(-4).map((b) => ({ id: b.id, text: b.text, found: !!b.found, day: b.day })) } : {}),
      ...(this.cure.lab ? { cure: { made: this.cure.made, data: this.cure.made || this.rsites.some((x) => x.kind === 'lab' && x.done), samples: this.players.reduce((a, q) => a + countItem(q.bag, 'sample'), countItem(this.storage.shared, 'sample')) } } : {}),
      ...(this.world.zones.length ? { wz: this.world.zones } : {}),
      ...(this.raid ? { raid: { stage: this.raid.stage, amount: this.raid.amount, t: Math.round(this.raid.t) } } : {}),
      ...(this.trader ? { trader: { x: Math.round(this.trader.x), y: Math.round(this.trader.y) } } : {}),
      ...(this.npcs.length ? { npcs: this.npcs.map((n) => ({ id: n.id, x: Math.round(n.x), y: Math.round(n.y), a: r2(n.a), hp: Math.round(n.hp), role: n.role, follow: n.follow })) } : {}),
      ...(this.survivors.length ? { survivors: this.survivors, people: this.people, morale: this.morale } : {}),
      ...(this.locks.size ? { locks: [...this.locks.keys()] } : {}),
      ...(this.winter() ? { winter: true } : {}),
      ...(this.mods.size ? { mods: [...this.mods] } : {}),
      ...(this.winT > 0 ? { rescued: true } : {}),
      ...(this.acid.length ? { acid: this.acid.map((a) => ({ x: Math.round(a.x), y: Math.round(a.y), r: a.r, t: r1(a.t) })) } : {}),
      ...(this.spits.length ? { spits: this.spits.map((q) => ({ sx: Math.round(q.sx), sy: Math.round(q.sy), tx: Math.round(q.tx), ty: Math.round(q.ty), p: r2(1 - q.t / q.dur) })) } : {}),
      vehicles: this.vehicles.map((v) => ({ id: v.id, kind: v.kind, x: r1(v.x), y: r1(v.y), a: r2(v.a), spd: Math.round(v.spd), fuel: r1(v.fuel), hp: Math.round(v.hp), maxHp: v.maxHp, broken: v.broken, seats: v.seats })),
      radio: { done: this.radioDone, lv: radioLevel(this.radioDone) },
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        ...(p.away ? { away: true } : {}),
        ...(p.sleeping ? { sleeping: true } : {}),
        ...(p.veh !== undefined ? { veh: p.veh, seat: p.seat } : {}),
        ...(p.pack ? { pack: p.pack } : {}),
        ...(p.mel ? { mel: p.mel } : {}),
        ...(p.job && p.job !== 'none' ? { job: p.job } : {}),
        ...((p.tut ?? 0) !== TUT_EVERY ? { tut: p.tut ?? 0 } : {}),
        ...((p.rested ?? 0) > 0 ? { rested: Math.ceil(p.rested ?? 0) } : {}),
        x: r1(p.x),
        y: r1(p.y),
        bodyAngle: r2(p.bodyAngle),
        aim: r2(p.aim),
        hp: Math.ceil(p.hp),
        maxHp: p.maxHp,
        hunger: r1(p.hunger),
        status: p.status,
        downTimer: r1(p.downTimer),
        reviveProgress: r2(p.reviveProgress),
        tool: p.tool,
        bag: p.bag,
        prim: p.prim,
        sec: p.sec,
        reloadT: r2(p.reloadT),
        shots: p.shots,
        swings: p.swings,
        kills: p.kills,
        ...(p.coin ? { coin: p.coin } : {}),
        ...(p.inf ? { inf: Math.round(p.inf) } : {}),
        ...(p.layer ? { layer: p.layer } : {}),
        ...(p.bf && Object.keys(p.bf).length ? { bf: Object.fromEntries(Object.entries(p.bf).map(([k, v]) => [k, Math.ceil(v as number)])) } : {}),
        searchId: p.search ? p.search.cid : 0,
        searchP: p.search ? r2(p.search.t / p.search.dur) : 0,
        viewing: p.viewing,
        storage: p.storage,
        ack: p.ack,
        dashTime: p.dashTime,
        dashCd: p.dashCd,
        dashDx: p.dashDx,
        dashDy: p.dashDy,
        stamina: r1(p.stamina),
        staminaDelay: r2(p.staminaDelay),
        stmMax: p.stmMax,
        stmRegen: r2(p.stmRegen ?? 1),
        spdMul: p.spdMul ?? 1,
        ...(p.noDash ? { noDash: true } : {}),
        fatigue: Math.round(p.fatigue ?? 0),
        cold: Math.round(p.cold ?? 0),
        ...(p.bleed ? { bleed: true } : {}),
        ...(p.frac ? { frac: p.frac } : {}),
        xp: p.xp.map(Math.floor),
        heat: r2(p.heat),
        tox: r1(p.tox),
      })),
      zombies: this.zombies.filter((z) => this.zActive(z)).map((z) => ({
        id: z.id,
        type: z.type,
        x: r1(z.x),
        y: r1(z.y),
        angle: r2(z.angle),
        hp: Math.ceil(z.hp),
        maxHp: Math.ceil(z.maxHp),
        flash: r2(z.flash),
        alert: z.state === 'chase' ? 2 : z.state === 'investigate' || z.state === 'search' ? 1 : 0,
        atk: z.atk,
        ...(z.elite ? { elite: true } : {}),
        ...(z.rd ? { rd: true } : {}),
        ...(z.qn ? { qn: true } : {}),
        ...(z.tele ? { tele: z.tele } : {}),
        ...(z.trait ? { trait: z.trait } : {}),
      })),
      bullets: this.bullets.map((b) => ({ id: b.id, owner: b.owner, x: r1(b.x), y: r1(b.y), vx: Math.round(b.vx), vy: Math.round(b.vy), ...(b.layer ? { l: b.layer } : {}) })),
    };
  }

  /** スナップショット（倉庫は変化したときだけ載せる） */
  snapshot(events: GameEvent[]): Snapshot {
    const send = this.storage.ver !== this.lastStorageSent;
    this.lastStorageSent = this.storage.ver;
    const d = this.takeObjDelta();
    return { ...this.view(send), events, objs: d.objs, removed: d.removed };
  }

  // ======================== メインステップ ========================

  step(dt: number): void {
    if (this.gameOver) return;
    if (this.goalT > 0) {
      this.goalT -= dt;
      if (this.goalT <= 0) return this.finish(true, 'goal');
    }
    if (this.cureT > 0) {
      this.cureT -= dt;
      if (this.cureT <= 0) return this.finish(true, 'cure');
    }
    if (this.winT > 0) {
      this.winT -= dt;
      if (this.winT <= 0) return this.finish(true);
    }
    this.time += dt;
    this.tick++;
    this.updateClock(dt);
    this.updateBuilds(dt);
    this.updateJobs(dt);
    this.updateVehicles(dt);
    this.updateThrowns(dt);
    this.updateAcid(dt);
    this.updateNpcs(dt);
    if (this.lit.length || this.alarms.length) this.updatePower(dt);
    this.updateSites(dt);
    if (this.trader && this.minute() >= 18 * 60) this.traderLeave();
    this.updateRaid(dt);
    this.updateZones(dt);
    this.updateTurrets(dt);
    this.updateBroadcast();
    this.checkScenario(dt);
    if ((this.achT -= dt) <= 0) {
      this.achT = 1;
      this.achTick();
    }
    if (this.tick % 10 === 0) this.updateTracks();
    if (this.tick % 30 === 0) for (const p of this.players) if (p.status === 'alive' && !((p.tut ?? 0) & TUT_DANGER) && this.tierAt(Math.floor(p.x / TILE), Math.floor(p.y / TILE)) >= 3) this.tutMark(p, TUT_DANGER);
    this.updateSleep();
    this.updateReturnAdvice();
    if (this.hordeNight && this.hordeWaves > 0) {
      this.hordeT -= dt;
      if (this.hordeT <= 0) {
        this.hordeT = 22;
        this.hordeWaves--;
        this.spawnHordeWave();
        if (this.hordeWaves < 2) this.events.push({ k: 'feed', cat: 'danger', t: '次の群れが来る！', c: '#e0583e', snd: 'alarm' });
      }
    }
    for (const p of this.players) {
      this.quiet = !!p.layer;
      this.noiseMul = p.bf?.calm ? 0.7 : 1;
      this.updatePlayer(p, dt);
    }
    this.quiet = false;
    this.noiseMul = 1;
    this.updateRevive(dt);
    this.flowTimer -= dt;
    if (this.flowTimer <= 0) {
      this.computeFlow();
      this.flowTimer = 0.4;
    } else if (this.flowRun) this.pumpFlow(FLOW_BUDGET);
    this.updateSpawning(dt);
    this.chunkTimer -= dt;
    if (this.chunkTimer <= 0) {
      this.chunkTimer = 0.5;
      this.updateChunks(false);
    }
    // 非アクティブなチャンクのゾンビは休眠（計算しない）
    for (const z of this.zombies) if (this.zActive(z)) this.updateZombie(z, dt);
    this.separateZombies();
    this.updateBullets(dt);
    this.updateContainers(dt);
    this.updateWeather(dt);
    this.updateAirdrop();
    this.zombies = this.zombies.filter((z) => !z.dead);
    this.bullets = this.bullets.filter((b) => !b.dead);

    if (this.players.length > 0 && !this.players.some((p) => p.status === 'alive' || p.status === 'down')) this.finish(false);
  }

  /** 終わり：救助された（won）／全滅 */
  private finish(won: boolean, ending: 'rescue' | 'cure' | 'goal' = 'rescue'): void {
    {
      this.run.won = won && ending === 'rescue';
      this.run.cured = won && ending === 'cure';
      if (won && ending !== 'goal') this.codex('ending', ending === 'cure' ? 'cure' : this.runMode === 'd30' ? 'rescue-d30' : 'rescue-endless');
      this.achTick();
      this.gameOver = true;
      this.result = {
        day: this.day,
        won,
        run: this.runMode,
        journal: this.journal.slice(-30),
        chapter: this.chapter,
        region: this.region,
        ...(won && ending === 'rescue' ? { carry: this.carryOut() } : {}),
        ...(won && ending === 'cure' ? { ending: 'cure' as const } : {}),
        ...(won && ending === 'goal' ? { ending: 'goal' as const } : {}),
        ...(this.scenName ? { scenario: this.scenName } : {}),
        notes: this.notesRead,
        titans: this.titansKilled,
        mods: [...this.mods],
        ...(this.weekly ? { weekly: this.weekly } : {}),
        score: Math.round((this.day * 100 + this.players.reduce((a, q) => a + q.kills, 0) * 5 + (won ? 2000 : 0) + this.notesRead * 20) * modMult([...this.mods])),
        players: this.players.map((p) => ({
          id: p.id,
          name: p.name,
          kills: p.kills,
          xp: p.xp.map(Math.floor),
          value: bagValue(this.storage.personal[p.id] ?? []) + Math.round(bagValue(this.storage.shared) / Math.max(1, this.players.length)),
        })),
      };
    }
  }

  // ======================== 時間・昼夜 ========================

  private updateClock(dt: number): void {
    const prev = this.phase;
    this.cycleT += dt;
    if (this.cycleT >= CYCLE_SECONDS) {
      this.cycleT -= CYCLE_SECONDS;
      this.day++;
    }
    this.phase = this.cycleT >= DAY_SECONDS ? 'night' : 'day';
    if (this.phase === 'day' && !this.noonRolled && this.minute() >= 13 * 60) {
      this.noonRolled = true;
      if (Math.random() < 0.5) this.rollWeather();
    }
    if (prev === this.phase) return;
    this.rollWeather();
    if (this.phase === 'night') {
      // 夜：大群が押し寄せるのではなく、闇の中で屋外の感染体が鋭くなる（巡回は少しだけ）
      this.spawnPatrols(1);
      this.powerUp();
      const finalNight = this.rescue.day > 0 && this.day + 1 >= this.rescue.day;
      // ボスの夜：10 日ごと・無線を直した晩・最後の夜。巨像が群れと一緒に来る
      this.bossPending = finalNight || this.day % (this.mods.has('bosses') ? 5 : 10) === 0 || this.bossNightDay === this.day;
      // 期限なしの節目の夜：30 女王・60 大移動＋女王・90 巨像＋女王
      const mile = this.runMode === 'endless' && [30, 60, 90].includes(this.day) && !finalNight;
      if (mile) {
        this.queenPending = true;
        if (this.day === 90) this.bossPending = true;
        this.hordeNight = true;
        this.hordeWaves = this.day === 30 ? 3 : 5;
        this.hordeT = 0;
        this.events.push({ k: 'banner', t: `DAY ${this.day} - ${this.day === 30 ? '巣の女王の夜' : this.day === 60 ? '大移動の夜' : '最終局面'}`, s: this.day === 30 ? '這う者を産み続ける女王が群れと来る' : this.day === 60 ? 'いつもより長く、多くの群れが押し寄せる。女王も来る' : '巨像と女王がそろって来る。朝まで持ちこたえろ', c: '#c08af0', snd: 'horde' });
      }
      const bossBanner = !mile && this.bossPending && !finalNight && !this.hordeDay(this.day);
      if (bossBanner) {
        this.hordeNight = true;
        this.hordeWaves = 2;
        this.hordeT = 0;
        this.events.push({ k: 'banner', t: `DAY ${this.day} - 巨像の夜`, s: '地響きが近づいてくる。巨大な感染体が群れを率いて来る — 突進は横に避け、壁にぶつけろ', c: '#e07a3a', snd: 'horde' });
      } else if (this.bossPending) this.events.push({ k: 'feed', cat: 'danger', t: '今夜は巨像も来る！ 突進は横に避け、壁にぶつけてよろめいた所を狙え', c: '#e07a3a', snd: 'alarm' });
      if (finalNight) {
        // 救助の前の晩：最後の防衛。いつもの大群より多く、長い
        this.hordeNight = true;
        this.hordeWaves = 5;
        this.hordeT = 0;
        this.events.push({ k: 'banner', t: `DAY ${this.day} - 最後の夜`, s: '夜明けに救助ヘリが来る。それまで拠点を守り抜け！', c: '#f0c040', snd: 'horde' });
      } else if (mile) {
        /* 節目の夜は上で準備した */
      } else if (this.hordeDay(this.day)) {
        // 大群の夜：拠点の柵も破られる。3回に分けて押し寄せる
        this.hordeNight = true;
        this.hordeWaves = 3;
        this.hordeT = 0;
        this.events.push({ k: 'banner', t: `DAY ${this.day} - 大群の夜`, s: '大群が押し寄せる。今夜は拠点の柵も破られる — 朝まで持ちこたえろ', c: '#e0583e', snd: 'horde' });
      } else if (!bossBanner) this.events.push({ k: 'banner', t: `DAY ${this.day} - 夜`, s: '闇が濃くなった。懐中電灯の光はゾンビにも見えている', c: '#aab4c8', snd: 'night' });
    } else {
      if (this.hordeNight) {
        // 大群の夜を越えた：生き残った人に経験値、拠点の収納箱に特別な補給
        this.hordeNight = false;
        this.hordeWaves = 0;
        this.hordeReward = true;
        this.run.hordes++;
        this.moraleAdd(5 - 5 * this.people.filter((q) => q.trait === 'nervous').length, '大群の夜を越えた');
        for (const z of this.zombies) z.keep = false;
        for (const p of this.players) {
          if (p.status !== 'alive') continue;
          this.tutMark(p, TUT_HORDE);
          this.gainXp(p, 2, 25);
          this.gainXp(p, 1, 15);
        }
        this.events.push({ k: 'banner', t: `DAY ${this.day}`, s: '大群の夜を越えた！ 拠点の収納箱に特別な補給が届いている', c: '#e0cfa8', snd: 'clear' });
      } else this.events.push({ k: 'banner', t: `DAY ${this.day}`, s: '夜を越えた。物資を集めて拠点へ持ち帰れ', c: '#e0cfa8', snd: 'day' });
      // 夜露：雨水タンクに毎朝少しだけ水が貯まる
      for (const o of this.world.objects.values())
        if (o.kind === 'raintank' && o.ready < RAINTANK_MAX && this.day > this.heatUntil) {
          o.ready++;
          this.changed.add(o.id);
        }
      // 戦闘不能者は拠点で復帰（持ち物は倒れた場所に落ちたまま）
      const cx = (CAMPFIRE_TILE.x + 0.5) * TILE;
      const cy = (CAMPFIRE_TILE.y + 0.5) * TILE;
      for (const p of this.players) {
        if (p.status !== 'dead') continue;
        p.status = 'alive';
        p.hp = p.maxHp * 0.6;
        p.hunger = Math.max(p.hunger, 60);
        p.bleed = false;
        p.frac = 0;
        p.cold = 0;
        // 最後に眠った寝床があればそこ、なければ拠点の焚き火のそば
        p.x = p.home ? p.home.x : cx - 50;
        p.y = p.home ? p.home.y : cy - 30;
        delete p.layer;
        this.giveStarterKit(p);
        this.events.push({ k: 'revive', id: p.id, x: p.x, y: p.y });
      }
      // 拠点の収納箱は毎朝補充（補給所・医務室のレベルで中身が増える）
      for (const o of this.world.objects.values()) {
        if (o.kind === 'box') {
          o.ready = 1;
          this.contents.set(o.id, this.morningSupplies(o));
          this.changed.add(o.id);
        }
      }
      this.peopleMorning();
      this.hordeReward = false;
      this.powerDown();
      if (this.trader) this.traderLeave();
      if (traderDay(this.day, this.rep.m)) this.traderArrive();
      this.factionMorning();
      // 救助の朝：生き残っていればクリア（少し間をおいて結果へ）
      if (this.rescue.day > 0 && this.day >= this.rescue.day) {
        this.winT = 7;
        this.events.push({ k: 'banner', t: '救助ヘリが到着！', s: `DAY ${this.day} — 生き延びた。全員、脱出する`, c: '#f0d070', snd: 'clear' });
        return;
      }
      this.checkRescueParts();
      this.checkCure();
      this.announceThreat();
      const sd = seasonDay(this.day);
      if (sd === 1 && this.day > 1) this.run.winterSurvived = true;
      if (sd === 1 && this.day > 1) this.events.push({ k: 'banner', t: '春が来た', s: '雪が解けた。菜園がまた育ち、食べ物も見つかるようになる', c: '#c9e08a', snd: 'day' });
      if (sd === this.winterStart() - 3)
        this.events.push({ k: 'feed', cat: 'danger', t: `あと 3 日で冬（DAY ${this.day + 3}〜）：菜園が育たず、食べ物が見つかりにくくなり、外は冷える。缶詰・保存食を備蓄し、コートと焚き火の用意を`, c: '#a8d0f0', snd: 'alarm' });
      if (sd === this.winterStart())
        this.events.push({ k: 'banner', t: '冬が来た', s: '雪が積もった。外は冷え、食べ物は乏しい。足跡を感染体に追われる', c: '#cfe6ff', snd: 'night' });
      this.writeDiary();
      // 夜明け：倒されずに残った巨像・女王は、近くに誰もいなければ去る（増え続けないように）
      for (const z of this.zombies) {
        if (z.dead || z.type !== 'titan') continue;
        if (this.players.some((q) => q.status !== 'dead' && Math.hypot(q.x - z.x, q.y - z.y) < 900)) continue;
        z.dead = true;
        this.events.push({ k: 'feed', cat: 'info', t: `${z.qn ? '巣の女王' : '巨像'}は夜明けとともに去っていった`, c: '#aab4c8' });
      }
      this.milestoneMorning();
      this.newJobs(true);
      this.peopleAsk();
      this.bcMorning();
      this.worldChanges();
      this.newSites(true);
      this.dayTip();
      // 次の補給物資の投下時刻
      this.dropAt = DAY_SECONDS * (0.12 + Math.random() * 0.45);
      this.noonRolled = false;
    }
  }

  // ======================== プレイヤー ========================

  private updatePlayer(p: SimPlayer, dt: number): void {
    // 通信が切れている仲間は、その場で待機（空腹・汚染・ダウンの時間も止める）
    if (p.away) {
      p.queue.length = 0;
      return;
    }
    // バッグの上限（マスと重さ）を、背負っている物・持っている武器から決め直す
    while (p.bag.length < BACKPACK_SLOTS) p.bag.push(null);
    {
      const cap = capacityOf(p.pack);
      setBagLimits(p.bag, cap.slots, cap.kg, slotKg(p.prim) + slotKg(p.sec));
    }
    for (const f of p.queue) {
      // 眠っている人は、動く・撃つ・ダッシュで目を覚ます
      if (p.sleeping) {
        if (Math.hypot(f.mx, f.my) > 0.1 || f.fire || f.dash) this.wake(p, '目を覚ました');
        else continue;
      }
      const px = p.x;
      const py = p.y;
      const dashing = p.dashTime > 0;
      // 車に乗っている間は歩かない（運転手の入力は車へ）
      const veh = p.veh ? this.vehicles.find((v) => v.id === p.veh) : undefined;
      if (veh) {
        if (p.seat === 0) veh.inp = { mx: f.mx, my: f.my };
      } else stepMovement(p, f, f.dt, p.status, this.worldOf(p));
      this.dayLog.walked += Math.hypot(p.x - px, p.y - py);
      if (!dashing && p.dashTime > 0) this.gainXp(p, 1, 1.5);
      if (p.status === 'alive' && p.dashTime > 0) p.stepNoiseT += f.dt * 3;
      else if (Math.hypot(p.x - px, p.y - py) > 0.5) p.stepNoiseT += f.dt;
      p.ack = f.seq;
      p.aim = f.aim;
      // 運転手は撃てない（同乗者は窓から撃てる）
      p.fire = f.fire && !(veh && p.seat === 0);
      p.revive = f.revive;
      p.tx = f.tx;
      p.ty = f.ty;
      if (f.tool >= 0 && f.tool < USABLE_SLOTS && f.tool !== p.tool) {
        p.tool = f.tool;
        p.reloadT = 0;
      }
      if (p.status !== 'alive') continue;
      if (f.op) this.invOp(p, f.op);
      if (f.interact) this.interact(p);
      if (f.reload) this.startReload(p);
      if (f.craft) this.craft(p, f.craft);
      if (f.eat) this.useFood(p, true);
      if (f.heal) this.useMeds(p, true);
      if (f.ping) this.ping(p, f.tx, f.ty);
    }
    if (p.queue.length > 0) p.idle = 0;
    else if ((p.idle += dt) > 0.3) {
      p.fire = false;
      p.revive = false;
    }
    p.queue.length = 0;
    p.warnCd = Math.max(0, p.warnCd - dt);
    // 反動は時間で戻る（武器ごとに戻り方が違う：ハンドガン・SMGは素早く、ライフルはゆっくり）
    {
      const hw = heldWeapon(p);
      const rec = hw ? HEAT_RECOVER[hw.id as WeaponId] : 5;
      p.heat = Math.max(0, p.heat - p.heat * rec * dt - 0.02 * dt);
    }
    if (p.stimT > 0) {
      p.stimT -= dt;
      if (p.stimT <= 0) this.applySkills(p);
    }
    if ((p.rested ?? 0) > 0) {
      p.rested = (p.rested ?? 0) - dt;
      if (p.rested <= 0) {
        p.rested = 0;
        this.applySkills(p);
      }
    }

    if (p.status === 'down') {
      p.search = null;
      p.viewing = 0;
      if (p.reviveProgress <= 0) p.downTimer -= dt;
      if (p.downTimer <= 0) this.killPlayer(p);
      return;
    }
    if (p.status !== 'alive') return;

    // 足音（歩きは小さく、走ると遠くまで聞こえる）
    if (p.stepNoiseT > 0.45) {
      p.stepNoiseT = 0;
      this.makeNoise(p.x, p.y, p.dashTime > 0 ? 220 : 70, false);
    }

    // 空腹（拠点の焚き火のそばで休んでいる間は減らない）
    const cfx = (CAMPFIRE_TILE.x + 0.5) * TILE;
    const cfy = (CAMPFIRE_TILE.y + 0.5) * TILE;
    const resting = Math.hypot(p.x - cfx, p.y - cfy) < 170 || !!this.nearKind(p, FIRE_KINDS, 170);
    this.updateInfection(p, dt);
    // 料理の効果：時間が減る・回復
    if (p.bf) {
      let changed = false;
      for (const k of Object.keys(p.bf) as BuffId[]) {
        p.bf[k]! -= dt;
        if (p.bf[k]! <= 0) {
          delete p.bf[k];
          changed = true;
        }
      }
      if (p.bf.regen && p.status === 'alive') p.hp = Math.min(p.maxHp, p.hp + 0.6 * dt);
      if (changed) this.updateMoveMods(p);
    }
    if (!resting) p.hunger = Math.max(0, p.hunger - (100 / PLAYER.hungerSeconds) * dt * ((p.rested ?? 0) > 0 ? 0.75 : 1) * (this.winter() ? 1.3 : 1) * (this.day <= this.heatUntil ? 1.3 : 1) * (p.job === 'cook' ? 0.85 : 1));
    if (p.hunger <= 0) {
      p.hp -= PLAYER.starveDps * dt;
      if (p.warnCd <= 0) {
        this.pop(p, '空腹でHPが減っている！ [Q]で食事', '#c99a5a');
        p.warnCd = 6;
      }
      if (p.hp <= 0) this.downPlayer(p);
      if (p.status !== 'alive') return;
    }
    // 拠点の焚き火のそばで休むと HP が回復
    if (resting && p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + MED_REGEN[this.base.med] * dt);
    this.updateTox(p, dt);
    if (p.status !== 'alive') return;
    this.updateBody(p, dt);
    if (p.status !== 'alive') return;

    // 探索の進行（動いたり攻撃を受けたら中断）
    if (p.search) {
      const s = p.search;
      const o = this.objGet(s.cid);
      if (!o || Math.hypot(p.x - s.x, p.y - s.y) > 26) {
        p.search = null;
      } else {
        s.t += dt;
        // こじ開けの音：周りの感染体を呼び寄せる
        if (s.loud) {
          s.noiseT = (s.noiseT ?? 0) - dt;
          if (s.noiseT <= 0) {
            s.noiseT = 0.8;
            this.makeNoise(p.x, p.y, 440, true);
            this.events.push({ k: 'smash', x: p.x, y: p.y, kind: 'safe' });
          }
        }
        if (s.t >= s.dur) {
          p.search = null;
          this.openContainer(p, o);
        }
      }
    }
    // 窓をよじ登る（動いたら中断）
    if (p.climb) {
      const c = p.climb;
      if (Math.hypot(p.x - c.x, p.y - c.y) > 26) p.climb = null;
      else if ((c.t += dt) >= c.dur) {
        p.climb = null;
        p.x = c.toX;
        p.y = c.toY;
        this.pop(p, '窓を乗り越えた', '#cccccc');
      }
    }
    // 中身を見ている入れ物から離れたら閉じる
    if (p.viewing === TRADE_ID) {
      if (!this.trader || Math.hypot(this.trader.x - p.x, this.trader.y - p.y) > 110) p.viewing = 0;
    } else if (p.viewing >= VEHICLE.trunkBase) {
      const v = this.vehicles.find((q) => trunkId(q) === p.viewing);
      if (!v || Math.hypot(v.x - p.x, v.y - p.y) > 110 || Math.abs(v.spd) > 40) p.viewing = 0;
    } else if (p.viewing) {
      const o = this.objGet(p.viewing);
      if (!o || Math.hypot((o.tx + 0.5) * TILE - p.x, (o.ty + 0.5) * TILE - p.y) > 100) p.viewing = 0;
    }
    if (p.storage && !this.nearKind(p, STORAGE_KINDS, 110)) p.storage = 0;

    // リロード
    if (p.reloadT > 0) {
      p.reloadT -= dt;
      if (p.reloadT <= 0) this.finishReload(p);
    }

    p.fireCd = Math.max(-1, p.fireCd - dt);
    p.swingCd = Math.max(0, p.swingCd - dt);
    p.useCd = Math.max(0, p.useCd - dt);
    if (!p.fire) {
      if (p.fireCd < 0) p.fireCd = 0;
      return;
    }
    switch (p.tool) {
      case Tool.Melee:
        if (p.swingCd <= 0) {
          this.swingAxe(p);
          p.swingCd = MELEE_STATS[(p.mel?.id as MeleeId) ?? 'none']?.interval ?? AXE.interval;
        }
        break;
      case Tool.Primary:
      case Tool.Secondary: {
        const slot = p.tool === Tool.Primary ? p.prim : p.sec;
        if (slot && isWeapon(slot.id)) this.fireWeapon(p, slot);
        else if (p.warnCd <= 0) {
          this.pop(p, p.tool === Tool.Primary ? 'メイン武器がない（Tabで装備）' : 'サブ武器がない', '#c87a6a');
          p.warnCd = 1.5;
        }
        break;
      }
      case Tool.Meds:
        if (p.useCd <= 0) {
          this.useMeds(p, true);
          p.useCd = 0.8;
        }
        break;
      case Tool.Food:
        if (p.useCd <= 0) {
          this.useFood(p, true);
          p.useCd = 0.8;
        }
        break;
    }
  }

  /** 汚染度：外縁の汚染帯・最深部・汚染地帯で上がり、離れると下がる。高いと HP が減り、せき込んでゾンビを呼ぶ */
  private updateTox(p: SimPlayer, dt: number): void {
    const tx = Math.floor(p.x / TILE);
    const ty = Math.floor(p.y / TILE);
    const ed = edgeDistance(tx, ty);
    const band = ed < EDGE_BAND ? 1 - ed / EDGE_BAND : 0;
    const loc = locationAt(this.world.locations, tx, ty);
    const deep = tierAtDistance(Math.hypot(tx - BASE_TX, ty - BASE_TY)) >= 4 ? 0.5 : 0;
    // 外縁に近づくほど急激に上がる（地図の端の手前で自然に引き返すことになる）
    // 地下：下水のガスで汚染が上がる（水路の上ほど強い。地下鉄の線路はましだが、抜けはしない）
    const gas = p.layer === 1 ? (this.under.terrainAt(tx, ty) === T_SHALLOW ? 1.2 : this.under.terrainAt(tx, ty) === T_FLOOR ? 0.1 : 0.4) : 0;
    const rate = p.layer ? gas : band * band * 34 + band * 4 + deep + (loc?.hot ? 2.2 : 0);
    if (rate > 0.05) p.tox = Math.min(100, p.tox + rate * dt * (p.bf?.clean ? 0.5 : 1));
    else p.tox = Math.max(0, p.tox - (inBase(p.x, p.y) ? 14 : 3) * dt);
    // 段階ごとの警告
    const stage = p.tox >= 80 ? 3 : p.tox >= 50 ? 2 : p.tox >= 20 ? 1 : 0;
    if (stage > p.toxWarn) {
      const msg = ['', '汚染度が上がっている。長居は危険', '汚染度 50% 超え：HP が減り始めた。引き返せ', '汚染度が危険域。せき込みでゾンビが寄ってくる'][stage];
      this.events.push({ k: 'feed', cat: 'danger', t: `${p.name}：${msg}`, c: '#c0d060', id: p.id, snd: stage >= 2 ? 'alarm' : undefined });
      this.pop(p, `汚染 ${Math.round(p.tox)}%`, '#c0d060');
    }
    p.toxWarn = stage === 0 && p.tox < 10 ? 0 : Math.max(p.toxWarn, stage);
    if (p.tox > 50) {
      p.hp -= ((p.tox - 50) / 18) * dt;
      if (p.hp <= 0) this.downPlayer(p);
    }
    if (p.tox > 70) {
      p.coughT -= dt;
      if (p.coughT <= 0) {
        p.coughT = 5 + Math.random() * 3;
        this.makeNoise(p.x, p.y, 420, false);
        this.pop(p, 'ゴホッ…', '#c0d060');
      }
    }
  }

  /** はじめの一日：ステップを達成（初めての時だけ知らせる。全部そろったら、ごほうび） */
  private tutMark(p: SimPlayer, bit: number): void {
    const cur = p.tut ?? 0;
    if (cur & bit) return;
    p.tut = cur | bit;
    const two = !!TUT2_STEPS.find((x) => x.bit === bit);
    const steps = two ? TUT2_STEPS : TUT_STEPS;
    const step = steps.find((x) => x.bit === bit);
    const left = steps.filter((x) => !(p.tut! & x.bit)).length;
    if (step) this.events.push({ k: 'feed', cat: 'up', t: `✓ ${two ? '生き延びる手引き' : 'はじめの一日'}：${step.title}${left ? `（あと ${left}）` : ''}`, c: '#c9e08a', id: p.id });
    if (two && (p.tut & TUT2_ALL) === TUT2_ALL) {
      for (const [id, n] of TUT2_REWARD) {
        const rest = addItem(p.bag, id as ItemId, n);
        if (rest > 0) addItem(this.storage.shared, id as ItemId, rest);
      }
      this.events.push({ k: 'banner', t: '生き延びる手引きを達成', s: 'ごほうび：武器強化キット・7.62mm弾×20・救急キット。あとは救助まで生き延びろ', c: '#e0c060', snd: 'level' });
    }
    if (!two && (p.tut & TUT_ALL) === TUT_ALL) {
      for (const [id, n] of TUT_REWARD) {
        const rest = addItem(p.bag, id as ItemId, n);
        if (rest > 0) addItem(this.storage.shared, id as ItemId, rest);
      }
      this.events.push({ k: 'feed', cat: 'up', t: `はじめの一日を達成！ ごほうび：包帯×2・9mm弾×24・缶詰×2。ここからは自由に生き延びよう`, c: '#e0c060', id: p.id, snd: 'day' });
    }
  }

  private pop(p: SimPlayer, t: string, c: string, s?: SoundKey): void {
    this.events.push({ k: 'pop', x: p.x, y: p.y - 30, t, c, id: p.id, s: s ?? (c === '#c87a6a' ? 'error' : undefined) });
  }

  private fireWeapon(p: SimPlayer, slot: Slot): void {
    if (p.reloadT > 0 || !slot.w || !isWeapon(slot.id)) return;
    const w = effectiveStats(slot.id, slot.w);
    if (slot.w.mag <= 0) {
      if (countItem(p.bag, w.ammo) > 0) this.startReload(p);
      else if (p.warnCd <= 0) {
        this.pop(p, `${ITEMS[w.ammo].name}がない`, '#c87a6a');
        p.warnCd = 1.5;
      }
      return;
    }
    const sk = skillMods(p.xp);
    while (p.fireCd <= 0 && slot.w.mag > 0) {
      const spread = w.spread + p.heat + Math.max(0, (p.fatigue ?? 0) - FATIGUE_BAD) / (100 - FATIGUE_BAD) * 0.07;
      for (let i = 0; i < w.pellets; i++) {
        const a = p.aim + (Math.random() - 0.5) * 2 * spread;
        const sp = w.bulletSpeed * (w.pellets > 1 ? 0.85 + Math.random() * 0.3 : 1);
        this.bullets.push({
          id: this.nextId++,
          owner: p.id,
          dmg: w.damage,
          knock: w.knock,
          x: p.x + Math.cos(p.aim) * MUZZLE,
          y: p.y + Math.sin(p.aim) * MUZZLE,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: w.bulletLife * (w.pellets > 1 ? 0.8 + Math.random() * 0.4 : 1),
          pierce: w.pierce,
          ap: w.armorPierce,
          hit: [],
          dead: false,
          ...(p.layer ? { layer: p.layer } : {}),
        });
      }
      // 反動：連射するほどばらつきが増える（グリップ・スキルで軽減）
      p.heat = Math.min(HEAT_MAX[slot.id as WeaponId] ?? 0.35, p.heat + w.recoil * sk.recoilMul * (p.job === 'soldier' ? 0.7 : 1) * (p.bf?.steady ? 0.7 : 1));
      if (!(hasPerk(p.xp, 'thrift') && Math.random() < 0.2)) slot.w.mag--;
      p.shots++;
      p.fireCd += w.fireInterval;
      this.makeNoise(p.x, p.y, w.noiseRadius * (p.job === 'hunter' ? 0.6 : 1), true);
      // セミオートは1クリック1発（押しっぱなしでも間隔を空けて撃つ）
      if (!w.auto) break;
    }
    if (slot.w.mag <= 0 && countItem(p.bag, w.ammo) > 0) this.startReload(p);
  }

  private startReload(p: SimPlayer): void {
    const key = p.tool === Tool.Primary ? 'prim' : p.tool === Tool.Secondary ? 'sec' : '';
    if (!key || p.reloadT > 0) return;
    const slot = p[key];
    if (!slot || !slot.w || !isWeapon(slot.id)) return;
    const w = effectiveStats(slot.id, slot.w);
    if (slot.w.mag >= w.magSize) return;
    if (countItem(p.bag, w.ammo) <= 0) {
      if (p.warnCd <= 0) {
        this.pop(p, `${ITEMS[w.ammo].name}がない`, '#c87a6a');
        p.warnCd = 1.5;
      }
      return;
    }
    p.reloadT = w.reloadTime * skillMods(p.xp).reloadMul;
    p.reloadSlot = key;
  }

  private finishReload(p: SimPlayer): void {
    p.reloadT = 0;
    const key = p.reloadSlot;
    p.reloadSlot = '';
    if (!key) return;
    const slot = p[key];
    if (!slot || !slot.w || !isWeapon(slot.id)) return;
    const w = effectiveStats(slot.id, slot.w);
    slot.w.mag += removeItem(p.bag, w.ammo, w.magSize - slot.w.mag);
  }

  private eat(p: SimPlayer, id: ItemId): void {
    const dish = dishOf(id);
    if (dish) {
      removeItem(p.bag, id, 1);
      p.hunger = Math.min(100, p.hunger + dish.hunger * (p.job === 'cook' ? 1.4 : 1));
      p.hp = Math.min(p.maxHp, p.hp + dish.hp);
      p.bf = { ...(p.bf ?? {}) };
      for (const b of dish.buffs) p.bf[b] = Math.max(p.bf[b] ?? 0, dish.dur * (p.job === 'cook' ? 1.25 : 1));
      this.updateMoveMods(p);
      this.pop(p, `${dish.name}：${dish.buffs.map((b) => BUFF_NAME[b]).join('・')}（${Math.round(dish.dur / 60)}分）`, '#e0b25a', 'eat');
      return;
    }
    if (id === 'stew' || id === 'tea') {
      removeItem(p.bag, id, 1);
      const was = (p.rested ?? 0) > 0;
      if (id === 'stew') {
        p.hunger = Math.min(100, p.hunger + 60 * (p.job === 'cook' ? 1.4 : 1));
        p.hp = Math.min(p.maxHp, p.hp + 20);
        p.rested = Math.max(p.rested ?? 0, 360);
      } else {
        p.tox = Math.max(0, p.tox - 30);
        p.hp = Math.min(p.maxHp, p.hp + 8);
        p.rested = Math.max(p.rested ?? 0, 120);
      }
      if (!was) this.applySkills(p);
      this.pop(p, id === 'stew' ? '温かいシチュー！ 空腹+60・HP+20・休息済み' : 'ハーブティー：汚染 -30・休息済み', '#e0b25a', 'eat');
      return;
    }
    removeItem(p.bag, id, 1);
    p.hunger = Math.min(100, p.hunger + (id === 'mre' ? 70 : 35) * (p.job === 'cook' ? 1.4 : 1));
    if (id === 'mre') p.hp = Math.min(p.maxHp, p.hp + 10);
    // 焚き火のそばで温かい食事：少し回復し、しばらく「休息済み」
    const cfd = Math.hypot((CAMPFIRE_TILE.x + 0.5) * TILE - p.x, (CAMPFIRE_TILE.y + 0.5) * TILE - p.y);
    if (cfd < 170 || this.nearKind(p, FIRE_KINDS, 170)) {
      p.hp = Math.min(p.maxHp, p.hp + 12);
      const was = (p.rested ?? 0) > 0;
      p.rested = Math.max(p.rested ?? 0, 180);
      if (!was) this.applySkills(p);
      this.pop(p, `焚き火で${ITEMS[id].name}を温めて食べた — 休息済み`, '#e0b25a', 'eat');
      return;
    }
    this.pop(p, `${ITEMS[id].name}を食べた`, '#c9a86a', 'eat');
  }

  private heal(p: SimPlayer, id: ItemId): void {
    if (id === 'painkiller' || id === 'salve') {
      removeItem(p.bag, id, 1);
      if (id === 'salve') {
        p.hp = Math.min(p.maxHp, p.hp + 15);
        if (p.bleed) p.bleed = false;
        this.pop(p, '薬草の軟膏：止血・HP +15', '#8fbf8a', 'heal');
      } else {
        p.hp = Math.min(p.maxHp, p.hp + 10);
        p.fatigue = Math.max(0, (p.fatigue ?? 0) - 25);
        this.pop(p, '鎮痛剤：HP +10・疲労 -25', '#8fbf8a', 'heal');
      }
      return;
    }
    if (id === 'splint') {
      removeItem(p.bag, id, 1);
      p.frac = 2;
      p.fracT = 150;
      this.updateMoveMods(p);
      this.pop(p, '添え木を当てた：約2分半で治る', '#8fbf8a', 'heal');
      return;
    }
    removeItem(p.bag, id, 1);
    if ((id === 'bandage' || id === 'medkit') && p.bleed) {
      p.bleed = false;
      this.pop(p, '止血した', '#8fbf8a');
    }
    const v = Math.round((id === 'medkit' ? 65 : id === 'stim' ? 15 : id === 'antitox' ? 10 : id === 'herbs' ? 12 : 25) * skillMods(p.xp).healMul * (p.job === 'medic' ? 1.5 : 1)) + (hasPerk(p.xp, 'patch') && id !== 'antitox' ? 15 : 0);
    p.hp = Math.min(p.maxHp, p.hp + v);
    if (id === 'medkit') p.tox = Math.max(0, p.tox - 25);
    if (id === 'antitox') p.tox = Math.max(0, p.tox - 60);
    if (id === 'abx') {
      p.inf = Math.max(0, (p.inf ?? 0) - 45 * (p.job === 'medic' ? 1.5 : 1));
      p.abxT = CYCLE_SECONDS * 0.4;
    }
    if (id === 'herbs') p.tox = Math.max(0, p.tox - 10);
    if (id === 'stim') {
      p.tox = Math.max(0, p.tox - 15);
      p.stimT = 30;
      this.applySkills(p);
      p.stamina = p.stmMax ?? PLAYER.maxStamina;
      p.staminaDelay = 0;
    }
    this.gainXp(p, 3, id === 'medkit' ? 5 : 2);
    this.pop(p, id === 'stim' ? `興奮剤！ HP +${v}・スタミナ全快` : id === 'antitox' ? '解毒剤：汚染度 -60' : id === 'abx' ? `抗生物質：感染 ${Math.round(p.inf ?? 0)}%・しばらく進まない` : `HP +${v}`, '#8fbf8a', 'heal');
  }

  private useFood(p: SimPlayer, explicit: boolean): boolean {
    const id: ItemId | null = countItem(p.bag, 'can') > 0 ? 'can' : countItem(p.bag, 'mre') > 0 ? 'mre' : null;
    if (!id) {
      if (explicit) this.pop(p, '食料がない', '#c87a6a');
      return false;
    }
    if (p.hunger >= 98) {
      if (explicit) this.pop(p, 'お腹はいっぱい', '#cccccc');
      return false;
    }
    this.eat(p, id);
    return true;
  }

  private useMeds(p: SimPlayer, explicit: boolean): boolean {
    // 出血・骨折の手当てを先に
    if (p.bleed && (countItem(p.bag, 'bandage') > 0 || countItem(p.bag, 'medkit') > 0)) {
      this.heal(p, countItem(p.bag, 'bandage') > 0 ? 'bandage' : 'medkit');
      return true;
    }
    if (p.frac === 1 && countItem(p.bag, 'splint') > 0) {
      this.heal(p, 'splint');
      return true;
    }
    // 汚染が重いときは解毒剤を優先
    if (p.tox >= 45 && countItem(p.bag, 'antitox') > 0) {
      this.heal(p, 'antitox');
      return true;
    }
    if (p.hp >= p.maxHp) {
      if (explicit) this.pop(p, 'HPは満タン', '#cccccc');
      return false;
    }
    // 減りが大きいときは救急キット、少ないときは包帯
    const big = p.maxHp - p.hp > 45;
    const hasK = countItem(p.bag, 'medkit') > 0;
    const hasB = countItem(p.bag, 'bandage') > 0;
    const hasH = countItem(p.bag, 'herbs') > 0;
    const id: ItemId | null = big && hasK ? 'medkit' : hasB ? 'bandage' : hasH ? 'herbs' : hasK ? 'medkit' : null;
    if (!id) {
      if (explicit) this.pop(p, '回復アイテムがない', '#c87a6a');
      return false;
    }
    this.heal(p, id);
    return true;
  }

  // ======================== インベントリ操作 ========================

  private invOp(p: SimPlayer, op: string): void {
    const parts = op.split(':');
    const [cmd, a, b] = parts;
    const n = (v: string | undefined) => Math.max(0, Math.floor(Number(v) || 0));
    switch (cmd) {
      case 'close':
        p.viewing = 0;
        p.storage = 0;
        break;
      case 'take': {
        // 入れ物 → バックパック
        if (n(a) !== p.viewing) return;
        if (p.viewing === TRADE_ID) return this.tradeOp(p, 'take', n(b));
        const c = this.contents.get(p.viewing);
        const s = c?.[n(b)];
        if (!c || !s) return;
        const left = addItem(p.bag, s.id, s.n, s.w);
        if (left === s.n) return this.pop(p, this.fullMsg(p), '#c87a6a');
        if (left > 0) s.n = left;
        else c[n(b)] = null;
        this.pop(p, ITEMS[s.id].name, '#d8c48a', 'loot');
        break;
      }
      case 'takeall': {
        if (n(a) !== p.viewing || p.viewing === TRADE_ID) return;
        const c = this.contents.get(p.viewing);
        if (!c) return;
        let any = false;
        for (let i = 0; i < c.length; i++) {
          const s = c[i];
          if (!s) continue;
          const left = addItem(p.bag, s.id, s.n, s.w);
          if (left < s.n) any = true;
          if (left > 0) s.n = left;
          else c[i] = null;
        }
        if (any) this.pop(p, '回収', '#d8c48a', 'loot');
        if (c.some((s) => s)) this.pop(p, this.fullMsg(p), '#c87a6a');
        break;
      }
      case 'put': {
        // バックパック → 入れ物
        if (n(a) !== p.viewing) return;
        if (p.viewing === TRADE_ID) return this.tradeOp(p, 'put', n(b));
        const c = this.contents.get(p.viewing);
        const s = p.bag[n(b)];
        if (!c || !s) return;
        const left = addItem(c, s.id, s.n, s.w);
        if (left > 0) s.n = left;
        else p.bag[n(b)] = null;
        break;
      }
      case 'use': {
        const s = p.bag[n(a)];
        if (!s) return;
        const cat = ITEMS[s.id].cat;
        if (cat === 'food') {
          if (p.hunger >= 98) return this.pop(p, 'お腹はいっぱい', '#cccccc');
          this.eat(p, s.id);
        } else if (cat === 'med') {
          const cleans = s.id === 'antitox' || s.id === 'herbs' || s.id === 'medkit' || s.id === 'stim';
          const treats = (p.bleed && (s.id === 'bandage' || s.id === 'medkit' || s.id === 'salve')) || (s.id === 'splint' && p.frac === 1) || s.id === 'painkiller' || (s.id === 'abx' && (p.inf ?? 0) > 0);
          if (s.id === 'splint' && p.frac !== 1) return this.pop(p, '骨折していない', '#cccccc');
          if (p.hp >= p.maxHp && !(cleans && p.tox > 0) && !treats) return this.pop(p, 'HPは満タン', '#cccccc');
          this.heal(p, s.id);
        } else if (isWeapon(s.id)) this.equip(p, n(a));
        else if (PACKS[s.id]) this.wearPack(p, n(a));
        else if (MELEE_STATS[s.id as MeleeId]) this.equipMelee(p, n(a));
        else if (s.id === 'note') this.readNote(p, n(a));
        else if (s.id === 'blueprint') this.readBlueprint(p, n(a));
        else if (s.id === 'decoy' || s.id === 'pipebomb') this.throwItem(p, s.id);
        else if (s.id === 'upkit') this.upgradeWeapon(p);
        break;
      }
      case 'equip':
        this.equip(p, n(a));
        break;
      case 'unequip': {
        if (a === 'pack') {
          this.takeOffPack(p);
          break;
        }
        if (a === 'mel') {
          if (!p.mel) return;
          if (freeSlots(p.bag) <= 0) return this.pop(p, this.fullMsg(p), '#c87a6a');
          const i = p.bag.findIndex((q) => !q);
          p.bag[i] = p.mel;
          p.mel = undefined;
          break;
        }
        const key = a === 'prim' ? 'prim' : 'sec';
        const s = p[key];
        if (!s) return;
        if (freeSlots(p.bag) <= 0) return this.pop(p, this.fullMsg(p), '#c87a6a');
        addItem(p.bag, s.id, 1, s.w);
        p[key] = null;
        p.reloadT = 0;
        break;
      }
      case 'drop': {
        // 足元に置く（袋に入る）
        const s = p.bag[n(a)];
        if (!s) return;
        const bag = this.groundBag(p.x, p.y);
        if (!bag) return;
        const left = addItem(this.contents.get(bag.id)!, s.id, s.n, s.w);
        if (left > 0) s.n = left;
        else p.bag[n(a)] = null;
        this.changed.add(bag.id);
        break;
      }
      case 'st': {
        // 拠点の倉庫：st:put:shared:<bagIdx> / st:take:personal:<idx> / st:putall:shared
        if (!p.storage) return;
        const dir = parts[1];
        const box = parts[2] === 'shared' ? this.storage.shared : this.storage.personal[p.id];
        if (!box) return;
        const i = n(parts[3]);
        if (dir === 'put') {
          const s = p.bag[i];
          if (!s) return;
          const left = addItem(box, s.id, s.n, s.w);
          if (left === s.n) return this.pop(p, '倉庫がいっぱい', '#c87a6a');
          if (left > 0) s.n = left;
          else p.bag[i] = null;
        } else if (dir === 'putall') {
          // 武器以外を全部預ける
          for (let k = 0; k < p.bag.length; k++) {
            const s = p.bag[k];
            if (!s || isWeapon(s.id)) continue;
            const left = addItem(box, s.id, s.n, s.w);
            if (left > 0) s.n = left;
            else p.bag[k] = null;
          }
        } else if (dir === 'take') {
          const s = box[i];
          if (!s) return;
          const left = addItem(p.bag, s.id, s.n, s.w);
          if (left === s.n) return this.pop(p, this.fullMsg(p), '#c87a6a');
          if (left > 0) s.n = left;
          else box[i] = null;
        }
        this.storage.ver++;
        break;
      }
      case 'build':
        this.build(p, a, n(b), n(parts[3]));
        break;
      case 'unbuild':
        this.unbuild(p, n(a));
        break;
      case 'ammo': {
        // 弾種の切り替え：ammo:prim|sec → 弾倉の中身をバッグに戻し、もう一方の弾で装填し直す
        const key = a === 'prim' ? 'prim' : 'sec';
        const slot = p[key];
        if (!slot || !slot.w || !isWeapon(slot.id)) return;
        const want = slot.w.ap ? 0 : 1;
        const next = ammoOf(slot.id, { ...slot.w, ap: want });
        if (countItem(p.bag, next) <= 0) return this.pop(p, `${ITEMS[next].name}を持っていない`, '#c87a6a');
        const left = addItem(p.bag, ammoOf(slot.id, slot.w), slot.w.mag);
        if (left > 0) return this.pop(p, this.fullMsg(p), '#c87a6a');
        slot.w.mag = 0;
        if (want) slot.w.ap = 1;
        else delete slot.w.ap;
        this.pop(p, `${ITEMS[next].name}に切り替え`, '#d8c48a', 'craft');
        p.tool = key === 'prim' ? Tool.Primary : Tool.Secondary;
        p.reloadT = 0;
        this.startReload(p);
        break;
      }
      case 'give': {
        // 近くの仲間に直接渡す：give:<相手のID>:<バッグの位置>
        const to = this.players.find((q) => q.id === n(a) && q !== p && q.status === 'alive' && Math.hypot(q.x - p.x, q.y - p.y) < GIVE_RANGE);
        const s = p.bag[n(b)];
        if (!to || !s) return this.pop(p, '仲間が近くにいない', '#c87a6a');
        const left = addItem(to.bag, s.id, s.n, s.w);
        if (left === s.n) return this.pop(p, `${to.name}のバッグがいっぱい`, '#c87a6a');
        if (left > 0) s.n = left;
        else p.bag[n(b)] = null;
        this.events.push({ k: 'pop', x: to.x, y: to.y - 30, t: `${p.name}から ${ITEMS[s.id].name}`, c: '#d8c48a', id: to.id, s: 'loot' });
        this.pop(p, `${to.name}に ${ITEMS[s.id].name} を渡した`, '#d8c48a');
        break;
      }
      case 'upg': {
        // 菜園の作物を選ぶ：upg:crop:<0..2>
        if (a === 'crop') {
          const c = Math.max(0, Math.min(CROPS.length - 1, n(b)));
          if (this.base.crop === c) return;
          this.base.crop = c;
          this.events.push({ k: 'feed', cat: 'info', t: `${p.name} が菜園の作物を「${CROPS[c].name}」に変えた（${CROPS[c].desc}）`, c: '#c9e08a' });
          return;
        }
        // 拠点設備の強化：upg:<facility>（バッグ → 共有倉庫の順に素材を使う）
        if (!this.nearKind(p, BENCH_KINDS, BENCH_RANGE)) return this.pop(p, '作業台の近くで行う', '#c87a6a');
        const def = FACILITIES.find((f) => f.id === a);
        if (!def) return;
        const lv = this.base[def.id];
        const cur = def.id === 'bench' ? lv - 1 : lv;
        const cost = def.costs[cur];
        if (!cost) return this.pop(p, 'これ以上強化できない', '#cccccc');
        const entries = Object.entries(cost) as [ItemId, number][];
        for (const [m, need] of entries)
          if (countItem(p.bag, m) + countItem(this.storage.shared, m) < need) return this.pop(p, `素材が足りない（${ITEMS[m].name}）`, '#c87a6a');
        for (const [m, need] of entries) {
          const got = removeItem(p.bag, m, need);
          if (got < need) removeItem(this.storage.shared, m, need - got);
        }
        this.base[def.id] = lv + 1;
        if (def.id === 'storage') this.resizeStorage();
        this.storage.ver++;
        this.events.push({ k: 'feed', cat: 'up', t: `${p.name} が拠点の${def.name}を強化した（Lv${this.base[def.id]}）`, c: '#e0cfa8', snd: 'level' });
        this.tutMark(p, TUT_UPGRADE);
        this.pop(p, `${def.name} 強化！`, '#e0cfa8', 'craft');
        break;
      }
      case 'mod': {
        // 武器にアタッチメントを付け外し：mod:prim|sec:<att>
        if (!this.nearKind(p, BENCH_KINDS, BENCH_RANGE)) return this.pop(p, '作業台の近くで行う', '#c87a6a');
        const key = a === 'prim' ? 'prim' : 'sec';
        const slot = p[key];
        const att = ATTACHMENTS.find((x) => x === b);
        if (!slot || !slot.w || !att || !isWeapon(slot.id)) return;
        if (slot.w[att]) {
          if (addItem(p.bag, att, 1) > 0) return this.pop(p, this.fullMsg(p), '#c87a6a');
          delete slot.w[att];
          this.pop(p, `${ITEMS[att].name}を外した`, '#d8c48a', 'craft');
        } else {
          if (removeItem(p.bag, att, 1) < 1) return this.pop(p, `${ITEMS[att].name}を持っていない`, '#c87a6a');
          // 光学サイトは1つだけ（付け替えると外したものはバッグへ）
          const other = att === 'scope' ? 'holo' : att === 'holo' ? 'scope' : null;
          if (other && slot.w[other]) {
            delete slot.w[other];
            if (addItem(p.bag, other, 1) > 0) {
              const bag = this.groundBag(p.x, p.y);
              if (bag) addItem(this.contents.get(bag.id)!, other, 1);
            }
          }
          slot.w[att] = 1;
          this.pop(p, `${ITEMS[att].name}を取り付けた`, '#d8c48a', 'craft');
          this.tutMark(p, TUT_UPGRADE);
        }
        slot.w.mag = Math.min(slot.w.mag, effectiveStats(slot.id, slot.w).magSize);
        break;
      }
    }
  }

  // ---- 投げる物（おとり時計・パイプ爆弾） ----
  private throwns: { kind: 'decoy' | 'pipebomb'; x: number; y: number; t: number; pulse: number; owner: number }[] = [];

  /** 狙った所へ投げる（届くのは 7 マスほど。壁があれば手前に落ちる） */
  private throwItem(p: SimPlayer, id: 'decoy' | 'pipebomb'): void {
    const want = Math.min(280, Math.hypot((p.tx + 0.5) * TILE - p.x, (p.ty + 0.5) * TILE - p.y) || 200);
    let x = p.x;
    let y = p.y;
    const dx = Math.cos(p.aim);
    const dy = Math.sin(p.aim);
    for (let d = 0; d < want; d += 10) {
      const nx = p.x + dx * d;
      const ny = p.y + dy * d;
      if (this.world.solid(Math.floor(nx / TILE), Math.floor(ny / TILE))) break;
      x = nx;
      y = ny;
    }
    removeItem(p.bag, id, 1);
    this.throwns.push({ kind: id, x, y, t: id === 'decoy' ? 10 : 2, pulse: 0, owner: p.id });
    this.events.push({ k: 'crash', x, y, hard: 0.15 });
    this.pop(p, id === 'decoy' ? 'おとり時計を投げた — 10 秒鳴り続ける' : 'パイプ爆弾を投げた！ 離れろ', '#e0b25a');
  }

  private updateThrowns(dt: number): void {
    for (const t of this.throwns) {
      t.t -= dt;
      t.pulse -= dt;
      if (t.kind === 'decoy' && t.pulse <= 0) {
        t.pulse = 1.2;
        this.makeNoise(t.x, t.y, 650, true);
      }
      if (t.kind === 'pipebomb') {
        if (t.pulse <= 0) {
          t.pulse = 0.35;
          this.events.push({ k: 'crash', x: t.x, y: t.y, hard: 0.1 });
        }
        // 導火線が尽きたら爆発（音でも寄せる）
        if (t.t <= 0) this.explode(t.x, t.y);
      }
    }
    this.throwns = this.throwns.filter((t) => t.t > 0);
  }

  /** 武器強化キット：手に持っている武器の品質を 1 段上げる（希少まで。それ以上は精鋭・特別な場所で） */
  private upgradeWeapon(p: SimPlayer): void {
    const key = p.tool === Tool.Primary ? 'prim' : p.tool === Tool.Secondary ? 'sec' : null;
    const w = key ? p[key] : null;
    if (!w || !w.w) return this.pop(p, '強化したい銃を手に持ってから使おう', '#c87a6a');
    const q = w.w.q ?? 0;
    if (q >= 2) return this.pop(p, 'キットで上げられるのは「希少」まで（それ以上は精鋭や特別な場所で）', '#c87a6a');
    removeItem(p.bag, 'upkit', 1);
    const keepMag = w.w.mag;
    Object.assign(w.w, { ...rollQuality(q + 1), mag: keepMag });
    this.events.push({ k: 'built', x: p.x, y: p.y, kind: 'bench', id: p.id, repair: true });
    this.pop(p, `${ITEMS[w.id].name}が「${QUALITY[q + 1].name}」になった！`, QUALITY[q + 1].color, 'level');
  }

  /** バッグがいっぱい／重すぎる、の出し分け */
  private fullMsg(p: SimPlayer): string {
    const cap = capacityOf(p.pack);
    return lastAddLimitedByWeight ? `重すぎる（${loadKg(p).toFixed(1)}/${cap.kg}kg）— リュックで増やせる` : `バッグがいっぱい（${cap.slots}マス）`;
  }

  /** リュックを背負う（背負っていた物はバッグへ） */
  private wearPack(p: SimPlayer, idx: number): void {
    const s = p.bag[idx];
    if (!s || !PACKS[s.id]) return;
    const old = p.pack;
    p.bag[idx] = old ? { id: old, n: 1 } : null;
    p.pack = s.id;
    const c = capacityOf(p.pack);
    this.pop(p, `${ITEMS[s.id].name}を背負った：${c.slots}マス・${c.kg}kg`, '#d8c48a', 'craft');
  }

  /** リュックを下ろす：増えていたマスが空で、重さも収まるときだけ */
  private takeOffPack(p: SimPlayer): void {
    if (!p.pack) return;
    const base = capacityOf(null);
    if (p.bag.slice(base.slots).some((x) => x)) return this.pop(p, `下ろす前に、リュックの分のマス（${base.slots + 1}番目以降）を空けよう`, '#c87a6a');
    const kg = loadKg(p) + 0.01;
    if (kg > base.kg) return this.pop(p, `重すぎて下ろせない（${kg.toFixed(1)}/${base.kg}kg）`, '#c87a6a');
    const free = p.bag.slice(0, base.slots).findIndex((x) => !x);
    if (free < 0) return this.pop(p, 'バッグに空きがない', '#c87a6a');
    p.bag[free] = { id: p.pack, n: 1 };
    p.pack = undefined;
    this.pop(p, 'リュックを下ろした', '#d8c48a');
  }

  private equip(p: SimPlayer, idx: number): void {
    const s = p.bag[idx];
    if (!s || !isWeapon(s.id)) return;
    const key = WEAPON_STATS[s.id].secondary ? 'sec' : 'prim';
    const cur = p[key];
    p.bag[idx] = cur ? { ...cur } : null;
    p[key] = { ...s, w: s.w ? { ...s.w } : { mag: 0 } };
    p.tool = key === 'prim' ? Tool.Primary : Tool.Secondary;
    p.reloadT = 0;
    this.pop(p, `${ITEMS[s.id].name}を装備`, '#d8c48a', 'craft');
  }

  /** 足元の袋（なければ作る） */
  private groundBag(x: number, y: number): SimObj | null {
    const tx = Math.floor(x / TILE);
    const ty = Math.floor(y / TILE);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const o = this.world.objAt(tx + dx, ty + dy);
        if (o && o.kind === 'bag') return o;
      }
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const ox = tx + dx;
      const oy = ty + dy;
      if (!this.world.inBounds(ox, oy) || this.world.solid(ox, oy) || this.world.objAt(ox, oy)) continue;
      const o: SimObj = { id: this.nextObjId++, kind: 'bag', tx: ox, ty: oy, hp: 1, maxHp: 1, ready: 0, regrowT: 0 };
      this.world.setObj(o);
      this.contents.set(o.id, emptyBag(16));
      this.changed.add(o.id);
      return o;
    }
    return null;
  }

  // ======================== 体調（疲労・冷え・ケガ） ========================

  /** ケガ：fracChance で骨折、bleedChance で出血 */
  private injure(p: SimPlayer, fracChance: number, bleedChance: number): void {
    if (p.status !== 'alive') return;
    if (!p.frac && Math.random() < fracChance) {
      p.frac = 1;
      p.fracT = 600;
      this.updateMoveMods(p);
      this.pop(p, '骨折！ 足が遅くダッシュできない — 添え木（布2・鉄くず1）を [H] で', '#e0583e', 'alarm');
    } else if (!p.bleed && Math.random() < bleedChance) {
      p.bleed = true;
      this.pop(p, '出血！ HP が減り続ける — 包帯で止血 [H]', '#e0583e', 'alarm');
    }
  }

  /** 歩く速さの倍率とダッシュ可否（ゲストの予測でも同じ値を使う） */
  private updateMoveMods(p: SimPlayer): void {
    const k = Math.max(0, ((p.fatigue ?? 0) - FATIGUE_BAD) / (100 - FATIGUE_BAD));
    // 重い荷物（大型バッテリー）：ひとりだと遅い。仲間がそばにいれば二人で運べる
    const heavy = countItem(p.bag, 'rpart3') > 0;
    const helper = heavy && this.players.some((q) => q !== p && q.status === 'alive' && !q.away && Math.hypot(q.x - p.x, q.y - p.y) < 100);
    const hv = heavy ? (helper ? 0.9 : 0.55) : 1;
    if (heavy && !p.heavyTold) {
      p.heavyTold = true;
      this.pop(p, '大型バッテリーは重い：ひとりだと遅い。仲間がそばにいれば二人で運べる', '#e0c060');
    }
    p.spdMul = r2((p.frac === 1 ? 0.7 : p.frac === 2 ? 0.88 : 1) * (1 - 0.18 * k) * hv * (p.bf?.fast ? 1.15 : 1));
    p.noDash = p.frac === 1;
  }

  private updateBody(p: SimPlayer, dt: number): void {
    // 疲労：起きている間に増える（休息済みならゆっくり）
    const fatBefore = p.fatigue ?? 0;
    if (!p.sleeping) p.fatigue = Math.min(100, fatBefore + FATIGUE_RATE * dt * ((p.rested ?? 0) > 0 ? 0.6 : 1));
    if (fatBefore < FATIGUE_BAD && (p.fatigue ?? 0) >= FATIGUE_BAD) this.pop(p, '疲れ切っている：狙いがぶれ、足が遅い — 夜に拠点のベッドで眠ろう', '#e0a33a');
    // 冷え：雨・嵐・夜の屋外で冷える。焚き火・たいまつ・かまどのそば、屋内、車の中で温まる。コートで半分
    const tx = Math.floor(p.x / TILE);
    const ty = Math.floor(p.y / TILE);
    let warm = false;
    for (let y = ty - 4; y <= ty + 4 && !warm; y++)
      for (let x = tx - 4; x <= tx + 4; x++) {
        const o = this.world.objAt(x, y);
        if (o && WARM_KINDS.has(o.kind) && Math.hypot((x + 0.5) * TILE - p.x, (y + 0.5) * TILE - p.y) < (o.kind === 'campfire' ? 180 : 130)) {
          warm = true;
          break;
        }
      }
    const indoor = INDOOR_FLOORS.has(this.world.terrainAt(tx, ty));
    let gain = 0;
    if (!indoor && !p.veh) {
      if (this.weather === 'storm') gain += 0.38 * this.wx;
      else if (this.weather === 'rain') gain += 0.26 * this.wx;
      if (this.phase === 'night') gain += 0.1;
      // 冬：晴れていても外は冷える（夜はさらに）
      if (this.winter()) gain += this.phase === 'night' ? 0.22 : 0.13;
      // 山岳：いつも冷える
      if (this.region === 'mountain') gain += this.phase === 'night' ? 0.18 : 0.08;
    }
    if (countItem(p.bag, 'coat') > 0) gain *= 0.5;
    if (p.bf?.warm) gain *= 0.3;
    const coldBefore = p.cold ?? 0;
    let c = coldBefore;
    if (warm) c -= 5 * dt;
    else if (gain > 0) c += gain * dt;
    else c -= (indoor || p.veh ? 0.8 : 0.35) * dt;
    p.cold = Math.max(0, Math.min(100, c));
    if ((coldBefore >= COLD_SLOW) !== (p.cold >= COLD_SLOW)) {
      this.applySkills(p);
      if (p.cold >= COLD_SLOW) this.pop(p, '体が冷えている：スタミナの回復が遅い — 焚き火・屋内で温まろう', '#8ac0e0');
    }
    if (p.cold >= COLD_HURT) {
      p.hp -= 0.35 * dt;
      if (p.hp <= 0) return this.downPlayer(p);
    }
    // 出血：止血するまで HP が減る
    if (p.bleed) {
      p.hp -= 0.7 * dt;
      if (p.hp <= 0) return this.downPlayer(p);
    }
    // 骨折：添え木を当てると早く治る（当てないと 10 分）
    if (p.frac) {
      p.fracT = (p.fracT ?? 600) - dt;
      if (p.fracT <= 0) {
        p.frac = 0;
        this.pop(p, '骨折が治った', '#8fbf8a');
      }
    }
    this.updateMoveMods(p);
  }

  /** 拠点の初期配置：ベッドは参加人数分。倉庫は 1 つ（個人・共有はタブで切り替え） */
  private setupBase(n: number): void {
    const bx = SAFEHOUSE.x + 2;
    const by = SAFEHOUSE.y + 2;
    const inHouse = (o: SimObj) => o.tx > bx && o.ty > by && o.tx < bx + 7 && o.ty < by + 5;
    const drop = (o: SimObj) => {
      this.world.removeObj(o.id);
      this.changed.delete(o.id);
      this.removed.push(o.id);
    };
    for (const o of [...this.world.objects.values()]) if (o.kind === 'stash' && inHouse(o)) drop(o);
    const beds = [...this.world.objects.values()].filter((o) => o.kind === 'bed' && inHouse(o)).sort((a, b) => a.tx - b.tx);
    for (let i = Math.max(1, n); i < beds.length; i++) drop(beds[i]);
    for (let i = beds.length; i < n; i++) {
      const tx = bx + 1 + i;
      const ty = by + 4;
      if (this.world.objAt(tx, ty) || this.world.solid(tx, ty)) continue;
      const o: SimObj = { id: this.nextObjId++, kind: 'bed', tx, ty, hp: 1, maxHp: 1, ready: 0, regrowT: 0 };
      this.world.setObj(o);
      this.changed.add(o.id);
    }
  }

  // ======================== 車両 ========================

  /** 道路の上に車を置く：拠点の近くに1台（最初の目標）、遠くに数台 */
  private spawnVehicles(): void {
    const roads: { x: number; y: number; d: number; horiz: boolean }[] = [];
    for (let y = 4; y < MAP_H - 4; y += 2)
      for (let x = 4; x < MAP_W - 4; x += 2) {
        if (this.world.terrainAt(x, y) !== T_ROAD) continue;
        const horiz = this.world.terrainAt(x - 1, y) === T_ROAD && this.world.terrainAt(x + 1, y) === T_ROAD;
        const vert = this.world.terrainAt(x, y - 1) === T_ROAD && this.world.terrainAt(x, y + 1) === T_ROAD;
        if (horiz === vert) continue; // 交差点・端は避ける
        let clear = true;
        for (let dy = -1; dy <= 1 && clear; dy++) for (let dx = -1; dx <= 1 && clear; dx++) if (this.world.solid(x + dx, y + dy) || this.world.objAt(x + dx, y + dy)) clear = false;
        if (!clear) continue;
        roads.push({ x, y, d: Math.hypot(x - BASE_TX, y - BASE_TY), horiz });
      }
    const picked: typeof roads = [];
    const pick = (lo: number, hi: number) => {
      const pool = roads.filter((r) => r.d >= lo && r.d < hi && picked.every((q) => Math.hypot(q.x - r.x, q.y - r.y) > 30));
      if (!pool.length) return null;
      const r = pool[Math.floor(Math.random() * pool.length)];
      picked.push(r);
      return r;
    };
    const make = (r: (typeof roads)[number] | null, kind: 'sedan' | 'pickup' | 'bike', fuel: number) => {
      if (!r) return;
      const maxHp = VKIND[kind].hp;
      this.vehicles.push({ id: this.vehSeq++, kind, x: (r.x + 0.5) * TILE, y: (r.y + 0.5) * TILE, a: r.horiz ? 0 : Math.PI / 2, spd: 0, fuel, hp: maxHp * 0.35, maxHp, broken: true, seats: Array(VKIND[kind].seats).fill(-1), inp: null, noiseT: 0 });
    };
    make(pick(14, 30), 'pickup', 18);
    for (const [lo, hi] of [[35, 70], [50, 100], [70, 130], [90, 160], [110, 190]] as [number, number][]) make(pick(lo, hi), Math.random() < 0.4 ? 'pickup' : 'sedan', Math.round(5 + Math.random() * 30));
    // バイク：速いが 1 人乗りでうるさい
    make(pick(18, 60), 'bike', 30);
    make(pick(60, 140), 'bike', 15);
    // ボート：川岸に。直さなくても動く（燃料は少し）
    const shore: { x: number; y: number; d: number }[] = [];
    for (let y = 4; y < MAP_H - 4; y += 2)
      for (let x = 4; x < MAP_W - 4; x += 2) {
        if (!boatFits(this.world as unknown as TileWorld, (x + 0.5) * TILE, (y + 0.5) * TILE)) continue;
        let land = false;
        for (let k = 2; k <= 3 && !land; k++) for (const [dx, dy] of [[k, 0], [-k, 0], [0, k], [0, -k]]) if (!this.world.solid(x + dx, y + dy) && this.world.terrainAt(x + dx, y + dy) !== T_SHALLOW) land = true;
        if (land) shore.push({ x, y, d: Math.hypot(x - BASE_TX, y - BASE_TY) });
      }
    shore.sort((a, b) => a.d - b.d);
    const boats: typeof shore = [];
    for (const want of [25, 70, 120]) {
      const c = shore.filter((q) => q.d >= want && boats.every((b) => Math.hypot(b.x - q.x, b.y - q.y) > 30))[0];
      if (c) boats.push(c);
    }
    for (const b of boats.slice(0, 2)) this.vehicles.push({ id: this.vehSeq++, kind: 'boat', x: (b.x + 0.5) * TILE, y: (b.y + 0.5) * TILE, a: 0, spd: 0, fuel: 25, hp: VKIND.boat.hp * 0.7, maxHp: VKIND.boat.hp, broken: false, seats: Array(3).fill(-1), inp: null, noiseT: 0 });
  }

  /** 近くの車（車体のまわり 1 マスちょっと） */
  private nearVehicle(p: SimPlayer): SimVehicle | null {
    let best: SimVehicle | null = null;
    let bd = 62;
    for (const v of this.vehicles) {
      const d = Math.min(Math.hypot(v.x - p.x, v.y - p.y), Math.hypot(trunkPos(v).x - p.x, trunkPos(v).y - p.y) + 6);
      if (d < bd) {
        bd = d;
        best = v;
      }
    }
    return best;
  }

  /** [F]：後ろならトランク、壊れていたら修理、燃料が少なければ給油、それ以外は乗る */
  private useVehicle(p: SimPlayer, v: SimVehicle): void {
    const tp = trunkPos(v);
    const name = VKIND[v.kind]?.name ?? '車';
    if (Math.hypot(tp.x - p.x, tp.y - p.y) < 30 && Math.abs(v.spd) < 20) {
      const id = trunkId(v);
      if (!this.contents.has(id)) this.contents.set(id, emptyBag(VKIND[v.kind]?.trunk ?? VEHICLE.trunkSlots));
      p.viewing = id;
      this.pop(p, 'トランクを開けた', '#d8c48a', 'loot');
      return;
    }
    if (v.broken) {
      const cost = p.job === 'mechanic' ? Object.fromEntries(Object.entries(VEHICLE.repairCost).map(([k, n]) => [k, Math.ceil((n as number) / 2)])) as Partial<Record<ItemId, number>> : (VEHICLE.repairCost as Partial<Record<ItemId, number>>);
      for (const [m, n] of Object.entries(cost) as [ItemId, number][])
        if (countItem(p.bag, m) + countItem(this.storage.shared, m) < n) return this.pop(p, `${name}は壊れている：直すには 鉄くず${cost.scrap}・武器パーツ${cost.parts}（足りない：${ITEMS[m].name}）`, '#c87a6a', 'error');
      this.payCost(p, cost);
      v.broken = false;
      v.hp = Math.max(v.hp, v.maxHp * 0.7);
      this.events.push({ k: 'built', x: v.x, y: v.y, kind: 'car', id: p.id, repair: true });
      this.gainXp(p, 2, 10);
      this.pop(p, `${name}を修理した！ 燃料 ${Math.round(v.fuel)}% — [F] で乗る`, '#93d07c', 'craft');
      return;
    }
    if (v.fuel < 65 && countItem(p.bag, 'fuel') > 0 && !v.seats.some((s) => s >= 0 && s !== p.id)) {
      removeItem(p.bag, 'fuel', 1);
      v.fuel = Math.min(100, v.fuel + VEHICLE.fuelPerCan);
      this.pop(p, `給油した：燃料 ${Math.round(v.fuel)}%`, '#e0b862', 'craft');
      return;
    }
    if (v.hp < v.maxHp * 0.5 && countItem(p.bag, 'scrap') >= 3) {
      removeItem(p.bag, 'scrap', 3);
      v.hp = Math.min(v.maxHp, v.hp + v.maxHp * 0.3);
      this.pop(p, `${name}を補修した（${Math.round((v.hp / v.maxHp) * 100)}%）`, '#93d07c', 'craft');
      return;
    }
    const seat = v.seats[0] < 0 ? 0 : v.seats.findIndex((s) => s < 0);
    if (seat < 0) return this.pop(p, '満席', '#c87a6a', 'error');
    v.seats[seat] = p.id;
    p.veh = v.id;
    p.seat = seat;
    p.search = null;
    p.dashTime = 0;
    const sp = seatPos(v, seat);
    p.x = sp.x;
    p.y = sp.y;
    this.pop(p, seat === 0 ? (v.fuel > 0 ? `運転席に乗った — 行きたい方向へ移動キー・[F] で降りる（燃料 ${Math.round(v.fuel)}%）` : '燃料がない！ ガソリン缶を探そう') : '同乗した — 窓から撃てる・[F] で降りる', '#8ac0e0');
  }

  private exitVehicle(p: SimPlayer, force = false): void {
    const v = this.vehicles.find((q) => q.id === p.veh);
    // ボート：岸のそばでないと降りられない
    if (v && v.kind === 'boat') {
      let spot: [number, number] | null = null;
      for (let r = 40; r <= 120 && !spot; r += 20)
        for (let k = 0; k < 16 && !spot; k++) {
          const a = (k / 16) * Math.PI * 2;
          const x = v.x + Math.cos(a) * r;
          const y = v.y + Math.sin(a) * r;
          const tx = Math.floor(x / TILE);
          const ty = Math.floor(y / TILE);
          if (!this.world.solid(tx, ty) && this.world.terrainAt(tx, ty) !== T_SHALLOW && this.world.terrainAt(tx, ty) !== T_BRIDGE) spot = [x, y];
        }
      if (!spot && !force) return this.pop(p, '岸に寄せてから降りる', '#c87a6a', 'error');
      const i = v.seats.indexOf(p.id);
      if (i >= 0) v.seats[i] = -1;
      if (i === 0) v.inp = null;
      p.veh = undefined;
      p.seat = undefined;
      if (spot) {
        p.x = spot[0];
        p.y = spot[1];
      }
      return;
    }
    p.veh = undefined;
    p.seat = undefined;
    if (!v) return;
    const i = v.seats.indexOf(p.id);
    if (i >= 0) v.seats[i] = -1;
    if (i === 0) v.inp = null;
    if (!force && Math.abs(v.spd) > 120) v.spd *= 0.5;
    // 車の横（空いている側）に降りる
    const c = Math.cos(v.a);
    const n = Math.sin(v.a);
    for (const [f, s] of [[0, -40], [0, 40], [-50, 0], [50, 0], [0, -64], [0, 64]]) {
      const x = v.x + c * f - n * s;
      const y = v.y + n * f + c * s;
      if (!this.world.solid(Math.floor(x / TILE), Math.floor(y / TILE))) {
        p.x = x;
        p.y = y;
        break;
      }
    }
  }

  private updateVehicles(dt: number): void {
    for (const v of this.vehicles) {
      // 席の確認：降りた・ダウンした・通信が切れた人は席から外す
      for (let i = 0; i < v.seats.length; i++) {
        const id = v.seats[i];
        if (id < 0) continue;
        const p = this.players.find((q) => q.id === id);
        if (!p || p.veh !== v.id || p.status !== 'alive' || p.away) {
          v.seats[i] = -1;
          if (p && p.veh === v.id && (p.status !== 'alive' || p.away)) {
            p.veh = undefined;
            p.seat = undefined;
          }
        }
      }
      const driver = v.seats[0] >= 0 ? this.players.find((q) => q.id === v.seats[0]) : undefined;
      const pushing = !!driver && !!v.inp && Math.hypot(v.inp.mx, v.inp.my) > 0.15;
      if (driver && Math.abs(v.spd) > 80) this.tutMark(driver, TUT_DRIVE);
      const spdBefore = v.spd;
      const hit = stepVehicle(v, driver ? v.inp : null, dt, this.world);
      // 体当たり：道の残骸・木・ドラム缶・木箱は、ぶつかると壊れる（速いほど一撃。押し続けても少しずつ）
      if (pushing)
        for (const c of lastCollided) {
          const o = this.world.objAt(c.tx, c.ty);
          if (!o || !RAMMABLE.has(o.kind) || !objIsSolid(o)) continue;
          o.hp -= hit > 0 ? hit * 0.6 : 45 * dt;
          if (Math.random() < 0.2 || hit > 0) this.changed.add(o.id);
          if (hit > 0) this.events.push({ k: 'smash', x: (o.tx + 0.5) * TILE, y: (o.ty + 0.5) * TILE, kind: o.kind });
          if (o.hp <= 0) {
            // 木は倒れ、残骸は脇へ押しのけられる（通れるようになる）。勢いがあればそのまま突き抜ける
            this.destroyObj(o);
            v.spd = hit > 0 ? spdBefore * 0.7 : v.spd * 0.75;
          }
        }
      if (hit > 180) {
        v.hp -= (hit - 180) * 0.12;
        this.events.push({ k: 'crash', x: v.x + Math.cos(v.a) * 26, y: v.y + Math.sin(v.a) * 26, hard: Math.min(1, hit / (VKIND[v.kind]?.maxSpeed ?? VEHICLE.maxSpeed)) });
        if (hit > 400)
          for (const id of v.seats) {
            if (id < 0) continue;
            const q = this.players.find((r) => r.id === id)!;
            this.damagePlayer(q, 6);
            this.injure(q, 0.25, 0.15);
          }
      }
      const speed = Math.abs(v.spd);
      // ゾンビを轢く：速ければ大ダメージ。車も傷んで少し遅くなる
      for (const z of this.zombies) {
        if (z.dead) continue;
        const dx = z.x - v.x;
        const dy = z.y - v.y;
        if (Math.abs(dx) > 60 || Math.abs(dy) > 60) continue;
        const r = VEHICLE.radius + ZOMBIE[z.type].radius;
        const d = Math.hypot(dx, dy);
        if (d >= r) continue;
        if (speed > 110) {
          const heavy = z.type === 'brute' ? 22 : z.type === 'soldier' || z.type === 'bloater' ? 8 : 3;
          this.damageZombie(z, speed * 0.42, v.seats[0] >= 0 ? v.seats[0] : -1, Math.cos(v.a), Math.sin(v.a), 260, true);
          v.hp -= heavy;
          v.spd *= z.type === 'brute' ? 0.55 : 0.88;
          this.events.push({ k: 'crash', x: z.x, y: z.y, hard: 0.3 });
        } else if (z.type === 'titan' && d > 0.01) {
          // 巨像は車を押しのける（動かせなければ乗り越える）。押すたびに車も傷む
          moveCircle(v, (-dx / d) * (r - d), (-dy / d) * (r - d), VEHICLE.radius, this.world);
          v.hp = Math.max(0, v.hp - 6 * dt);
        } else if (d > 0.01) {
          z.x = v.x + (dx / d) * r;
          z.y = v.y + (dy / d) * r;
        }
      }
      // 歩いている人は押しのける
      for (const p of this.players) {
        if (p.veh || p.status === 'dead') continue;
        const dx = p.x - v.x;
        const dy = p.y - v.y;
        const d = Math.hypot(dx, dy);
        const r = VEHICLE.radius + PLAYER.radius;
        if (d < r && d > 0.01) {
          p.x = v.x + (dx / d) * r;
          p.y = v.y + (dy / d) * r;
        }
      }
      // エンジン音：走っている間はゾンビが寄ってくる
      if (speed > 20) {
        v.noiseT -= dt;
        if (v.noiseT <= 0) {
          v.noiseT = 0.6;
          this.makeNoise(v.x, v.y, (280 + speed * 0.7) * (VKIND[v.kind]?.noise ?? 1), false);
        }
      }
      if (v.hp <= 0 && !v.broken) {
        v.hp = 0;
        v.broken = true;
        v.spd = 0;
        this.events.push({ k: 'break', x: v.x, y: v.y, kind: 'car' });
        this.events.push({ k: 'feed', cat: 'danger', t: `車が壊れた！ 直すには 鉄くず${VEHICLE.repairCost.scrap}・武器パーツ${VEHICLE.repairCost.parts}`, c: '#e0583e' });
        for (const id of [...v.seats]) if (id >= 0) this.exitVehicle(this.players.find((q) => q.id === id)!, true);
      }
      // 乗っている人を座席の位置へ
      v.seats.forEach((id, i) => {
        if (id < 0) return;
        const p = this.players.find((q) => q.id === id);
        if (!p) return;
        const sp = seatPos(v, i);
        p.x = sp.x;
        p.y = sp.y;
      });
    }
  }

  // ======================== 異変（特定の場所のイベント） ========================
  sites: (SiteSnap & { guards: boolean; crates?: number[] })[] = [];
  private siteSeq = 1;
  private siteT = 0;

  /** その日の異変を 1〜2 か所に起こす（危険な場所・依頼と重ならない所） */
  /** 前の日の箱が開けられないまま残っていたら片付ける（中身・オブジェクトが日ごとに増え続けないように） */
  private dropStale(id: number | undefined): void {
    if (!id) return;
    const o = this.world.objects.get(id);
    if (!o || !o.ready) return;
    const near = this.players.some((p) => p.viewing === id || p.search?.cid === id || Math.hypot(p.x - (o.tx + 0.5) * TILE, p.y - (o.ty + 0.5) * TILE) < 700);
    if (near) return;
    this.world.removeObj(id);
    this.contents.delete(id);
    this.changed.delete(id);
    this.removed.push(id);
  }

  private newSites(announce: boolean): void {
    for (const st of this.sites) if (!st.done) for (const id of st.crates ?? [st.crate]) this.dropStale(id);
    const used = new Set(this.jobs.map((j) => j.loc));
    const cands = this.world.locations.map((l, i) => ({ l, i })).filter(({ l, i }) => l.tier >= 2 && l.kind !== 'base' && l.kind !== 'ruin' && !used.has(i));
    const n = 1 + (Math.random() < 0.5 ? 1 : 0);
    const out: (SiteSnap & { guards: boolean })[] = [];
    for (let k = 0; k < n && cands.length; k++) {
      const { l, i } = cands.splice(Math.floor(Math.random() * cands.length), 1)[0];
      const kind: SiteSnap['kind'] = l.kind === 'military' || l.kind === 'police' ? 'armory' : Math.random() < 0.5 ? 'heli' : 'nest';
      const spot = this.crateSpot(i);
      if (!spot) continue;
      const o: SimObj = { id: this.nextObjId++, kind: kind === 'heli' ? 'drop' : kind === 'armory' ? 'wcase' : 'mcrate', tx: spot[0], ty: spot[1], hp: 1, maxHp: 1, ready: 1, regrowT: 0 };
      this.world.setObj(o);
      this.changed.add(o.id);
      // 中身：遠い・危険なほど良い。伝説級が出ることも
      const c = emptyBag(8);
      const pool: WeaponId[] = kind === 'armory' ? ['dmr', 'rifle', 'hunting'] : ['smg', 'rifle', 'shotgun', 'hunting', 'dmr'];
      const wid = pool[Math.floor(Math.random() * pool.length)];
      addItem(c, wid, 1, { mag: 0, ...rollQuality(Math.random() < 0.25 ? 4 : 3) });
      addItem(c, ammoOf(wid), 20 + Math.floor(Math.random() * 20));
      addItem(c, ATTACHMENTS[Math.floor(Math.random() * ATTACHMENTS.length)], 1);
      addItem(c, kind === 'nest' ? 'antitox' : kind === 'heli' ? 'pack3' : 'upkit', 1);
      if (Math.random() < 0.5) addItem(c, 'stim', 1);
      this.contents.set(o.id, c);
      const name = kind === 'heli' ? `${l.name}に墜落したヘリ` : kind === 'nest' ? `${l.name}の感染体の巣` : `${l.name}の封鎖された武器庫`;
      out.push({ id: this.siteSeq++, kind, name, tx: spot[0], ty: spot[1], crate: o.id, guards: false });
    }
    // 生存者の救出・物資の車列も、ときどき混ざる
    this.npcs = this.npcs.filter((n) => n.follow >= 0);
    if (this.survivors.length < 4 + 2 * this.base.housing && Math.random() < 0.45) {
      const st = this.newSurvivorSite();
      if (st) out.push(st);
    }
    if (Math.random() < 0.3) {
      const st = this.newConvoySite();
      if (st) out.push(st);
    }
    this.sites = out;
    if (announce && out.length)
      this.events.push({ k: 'feed', cat: 'danger', t: `無線：異変 — ${out.map((x) => x.name).join('／')}。見張りは手強いが、良い物がある（地図に◆）`, c: '#c08af0', snd: 'alarm' });
  }

  private updateSites(dt: number): void {
    this.siteT -= dt;
    if (this.siteT > 0) return;
    this.siteT = 0.5;
    for (const st of [...this.sites, ...this.rsites]) {
      if (st.done) continue;
      if (st.kind === 'survivor') {
        // 生存者：連れ帰るか、倒れるまで
        const n = this.npcs.find((q) => q.siteId === st.id);
        if (!n) st.done = true;
        else if (!st.guards && this.players.some((p) => p.status === 'alive' && Math.hypot(p.x / TILE - st.tx, p.y / TILE - st.ty) < 40)) {
          st.guards = true;
          (['walker', 'runner', 'walker', 'brute', 'runner'] as ZombieType[]).forEach((t, k) => {
            const a = (k / 5) * Math.PI * 2;
            const z = this.spawnZombie(t, (st.tx + 0.5 + Math.cos(a) * 5) * TILE, (st.ty + 0.5 + Math.sin(a) * 5) * TILE);
            moveCircle(z, 0, 0, ZOMBIE[z.type].radius, this.world);
            z.keep = true;
          });
        }
        continue;
      }
      if (st.kind === 'convoy' && this.minute() >= 18 * 60) {
        // 車列は夕方に去る（開けなかった箱は消える）
        st.done = true;
        for (const id of st.crates ?? [st.crate]) {
          const o = this.world.objects.get(id);
          if (o && o.ready) this.destroyObj(o);
        }
        this.events.push({ k: 'feed', cat: 'info', t: `${st.name}は去った`, c: '#aab4c8' });
        continue;
      }
      const crate = this.world.objects.get(st.crate);
      if (!crate || !crate.ready) {
        st.done = true;
        if (st.kind === 'tower') for (const q of this.players) if (q.status === 'alive') this.tutMark(q, TUT_PART);
        if (st.kind === 'stash') this.run.stashes++;
        if (st.kind === 'convoy') this.run.convoys++;
        if (st.kind === 'stash') this.events.push({ k: 'feed', cat: 'loot', t: `${st.name}を見つけた`, c: '#7fd8d0', snd: 'clear' });
        else if (st.kind === 'tower') this.events.push({ k: 'feed', cat: 'up', t: `${st.name}を制圧 — 救助無線の部品を拠点の無線へ持ち帰れ`, c: '#f0d070', snd: 'clear' });
        else if (st.kind === 'lab') this.events.push({ k: 'feed', cat: 'up', t: `${st.name}を奪還 — 研究データを手に入れた。検体 3 つを集めて作業台で治療薬を作れ`, c: '#7fe0c0', snd: 'clear' });
        else this.events.push({ k: 'feed', cat: 'up', t: `異変を制圧：${st.name}`, c: '#c08af0', snd: 'clear' });
        for (const p of this.players) if (p.status === 'alive') this.gainXp(p, 1, 30);
        continue;
      }
      // 誰かが近づいたら見張りを出す（精鋭を含む）
      if (st.kind === 'stash') continue;
      if (!st.guards && this.players.some((p) => p.status === 'alive' && Math.hypot(p.x / TILE - st.tx, p.y / TILE - st.ty) < 40)) {
        st.guards = true;
        const tier = this.tierAt(st.tx, st.ty);
        const types: ZombieType[] = st.kind === 'convoy' ? ['soldier', 'soldier', 'runner', 'soldier', 'brute'] : st.kind === 'tower' ? (['soldier', 'runner', 'brute', 'walker', 'runner', 'soldier', 'brute', 'runner'] as ZombieType[]).slice(0, 4 + tier) : st.kind === 'nest' ? ['walker', 'runner', 'walker', 'runner', 'bloater', 'walker', 'runner', 'brute'] : st.kind === 'armory' ? ['soldier', 'soldier', 'brute', 'soldier'] : st.kind === 'lab' ? ['soldier', 'spitter', 'brute', 'soldier', 'runner', 'spitter'] : ['soldier', 'runner', 'brute', 'soldier', 'runner'];
        types.forEach((t, k) => {
          const a = (k / types.length) * Math.PI * 2;
          for (let r = 2; r < 7; r++) {
            const x = st.tx + 0.5 + Math.cos(a) * r;
            const y = st.ty + 0.5 + Math.sin(a) * r;
            if (this.world.solid(Math.floor(x), Math.floor(y))) continue;
            const z = this.spawnZombie(t, x * TILE, y * TILE, k < (st.kind === 'tower' ? Math.max(1, tier - 2) : st.kind === 'nest' ? 1 : 2));
            z.keep = true;
            z.homeX = (st.tx + 0.5) * TILE;
            z.homeY = (st.ty + 0.5) * TILE;
            break;
          }
        });
      }
    }
  }

  // ======================== 救助（モード・エンディング） ========================
  /** 遊び方：30 日目の朝に救助が来る／期限なし */
  runMode: RunMode = 'endless';
  /** 救助の進み具合：stage 0 部品集め・1 修理待ち・2 呼べる・3 呼んだ。day = 救助が来る日（0 = 未定） */
  rescue = { stage: 0, parts: 0, day: 0 };
  /** 救助無線の部品がある場所（通信塔など）。毎朝入れ替わる異変とは別で、ずっと残る */
  rsites: (SiteSnap & { guards: boolean; crates?: number[]; levers?: number[] })[] = [];
  /** 救助ヘリが着くまでの演出の残り秒 */
  private winT = 0;
  /** 救助を呼ぶ前の確認（もう一度 [F]） */
  private callConfirm = new Map<number, number>();

  /** 始め方：拠点（いつもの）・森の山小屋・街の真ん中・車ひとつ */
  start: 'base' | 'cabin' | 'city' | 'car' = 'base';
  setStart(choice: string): void {
    const c = choice === 'cabin' || choice === 'city' || choice === 'car' ? choice : 'base';
    this.start = c;
    if (c === 'base') return;
    const place = (tx: number, ty: number) => {
      this.players.forEach((p, i) => {
        const a = (i / Math.max(1, this.players.length)) * Math.PI * 2;
        p.x = (tx + 0.5) * TILE + Math.cos(a) * 26;
        p.y = (ty + 0.5) * TILE + Math.sin(a) * 26;
        moveCircle(p, 0, 0, PLAYER.radius, this.world);
      });
    };
    const freeIn = (l: Location): [number, number] | null => {
      for (let t = 0; t < 200; t++) {
        const x = l.x + 1 + Math.floor(Math.random() * Math.max(1, l.w - 2));
        const y = l.y + 1 + Math.floor(Math.random() * Math.max(1, l.h - 2));
        if (!this.world.solid(x, y) && !this.world.objAt(x, y) && INDOOR_FLOORS.has(this.world.terrainAt(x, y))) return [x, y];
      }
      return null;
    };
    const pickLoc = (ok: (l: Location) => boolean): { l: Location; spot: [number, number] } | null => {
      const cands = this.world.locations.filter((l) => l.kind !== 'base' && l.kind !== 'ruin' && ok(l)).sort(() => Math.random() - 0.5);
      for (const l of cands) {
        const spot = freeIn(l);
        if (spot) return { l, spot };
      }
      return null;
    };
    let where = '';
    if (c === 'cabin' || c === 'city') {
      const want = c === 'cabin' ? 'forest' : 'commercial';
      const hit =
        (c === 'cabin' ? pickLoc((l) => l.name.includes('山小屋') && l.tier <= 2) ?? pickLoc((l) => l.name.includes('山小屋')) : pickLoc((l) => (l.kind === 'market' || l.kind === 'gas') && l.tier === 2)) ??
        pickLoc((l) => l.tier <= (c === 'cabin' ? 2 : 3) && districtAt(this.world.districts, l.x + 1, l.y + 1)?.kind === want) ??
        pickLoc((l) => l.tier === 2);
      if (hit) {
        place(hit.spot[0], hit.spot[1]);
        where = hit.l.name;
        // 始めた建物に寝床を 1 つ（夜はここで眠れる）。ここが「戻る場所」
        for (let t = 0; t < 60; t++) {
          const x = hit.l.x + 1 + Math.floor(Math.random() * Math.max(1, hit.l.w - 2));
          const y = hit.l.y + 1 + Math.floor(Math.random() * Math.max(1, hit.l.h - 2));
          if (this.world.solid(x, y) || this.world.objAt(x, y) || !INDOOR_FLOORS.has(this.world.terrainAt(x, y)) || Math.hypot(x - hit.spot[0], y - hit.spot[1]) < 1.5) continue;
          const cot: SimObj = { id: this.nextObjId++, kind: 'cot', tx: x, ty: y, hp: 150, maxHp: 150, ready: 0, regrowT: 0 };
          this.world.setObj(cot);
          this.changed.add(cot.id);
          break;
        }
        for (const p of this.players) p.home = { x: p.x, y: p.y };
      }
      for (const p of this.players) {
        if (c === 'cabin') {
          p.prim = { id: 'hunting', n: 1, w: { mag: WEAPON_STATS.hunting.magSize } };
          addItem(p.bag, ammoOf('hunting'), 10);
          addItem(p.bag, 'can', 1);
          addItem(p.bag, 'cloth', 2);
        } else {
          addItem(p.bag, 'ammo9', 30);
          addItem(p.bag, 'medkit', 1);
        }
      }
    } else {
      // 車ひとつ：危険度 2 の道路の上に、直したピックアップと燃料。拠点まで帰るのが最初の目標
      const v = this.vehicles.find((q) => q.kind === 'pickup') ?? this.vehicles[0];
      for (let t = 0; t < 400 && v; t++) {
        const x = 20 + Math.floor(Math.random() * (MAP_W - 40));
        const y = 20 + Math.floor(Math.random() * (MAP_H - 40));
        if (this.world.terrainAt(x, y) !== T_ROAD || tierAtDistance(Math.hypot(x - BASE_TX, y - BASE_TY)) !== 2) continue;
        v.x = (x + 0.5) * TILE;
        v.y = (y + 0.5) * TILE;
        v.broken = false;
        v.hp = v.maxHp;
        v.fuel = 100;
        place(x, y + 2);
        where = `${directionName(x, y)}の道路`;
        break;
      }
      for (const p of this.players) addItem(p.bag, 'fuel', 1);
    }
    const label = { cabin: '森の山小屋', city: '街の真ん中', car: '車ひとつ' }[c];
    this.events.push({ k: 'feed', cat: 'info', t: `始め方：${label}（${where}）— 拠点まで約 ${Math.round(Math.hypot(this.players[0].x / TILE - BASE_TX, this.players[0].y / TILE - BASE_TY))}m（地図の家の印）。夜までに安全な場所を確保しよう`, c: '#e0a33a' });
  }

  /** 倒した巨像の数（解放要素の条件） */
  titansKilled = 0;
  /** 交易：拠点に来ている商人（いなければ null） */
  trader: { x: number; y: number } | null = null;
  private traderArrive(): void {
    this.trader = { x: (CAMPFIRE_TILE.x - 4 + 0.5) * TILE, y: (CAMPFIRE_TILE.y + 1.5) * TILE };
    this.contents.set(TRADE_ID, traderStock(this.day, Math.random, this.rep.m));
    this.tradeGain = 0;
    this.events.push({ k: 'feed', cat: 'loot', t: '商人の一団が拠点に来た（夕方 18 時まで）— 貴重品・余った物を 💰 に替えて、弾や珍しい物と交換できる', c: '#e0c060', snd: 'alarm' });
  }
  private traderLeave(): void {
    this.trader = null;
    this.contents.delete(TRADE_ID);
    for (const p of this.players) if (p.viewing === TRADE_ID) p.viewing = 0;
    this.events.push({ k: 'feed', cat: 'info', t: `商人の一団は去った（次は ${this.rep.m >= 70 ? 2 : 3} 日後）`, c: '#aab4c8' });
  }
  /** 地下（下水道・地下鉄）の地図と出入口 */
  under!: TileWorld<SimObj>;
  /** 建物の 2 階 */
  upper!: TileWorld<SimObj>;
  ulinks: UnderLink[] = [];
  /** 地下で出した音は地上に届かない（そのプレイヤーの処理中だけ立てる） */
  private quiet = false;
  /** そのプレイヤーの処理中の音の倍率（料理「静か」） */
  private noiseMul = 1;
  worldOf(p: { layer?: number }): TileWorld<SimObj> {
    return p.layer === 1 ? this.under : p.layer === 2 ? this.upper : this.world;
  }
  /** 地上・地下どちらのオブジェクトでも ID で引く */
  objGet(id: number): SimObj | undefined {
    return this.world.objects.get(id) ?? (isUnderId(id) ? this.under.objects.get(id) : isUpperId(id) ? this.upper.objects.get(id) : undefined);
  }
  /** マンホール・駅の階段・はしご：地上と地下を行き来する */
  private useHatch(p: SimPlayer): boolean {
    if (p.veh) return false;
    const W = this.worldOf(p);
    const tx = Math.floor(p.x / TILE);
    const ty = Math.floor(p.y / TILE);
    for (let y = ty - 1; y <= ty + 1; y++)
      for (let x = tx - 1; x <= tx + 1; x++) {
        const o = W.objAt(x, y);
        if (!o || (o.kind !== 'manhole' && o.kind !== 'stairs' && o.kind !== 'ladder' && o.kind !== 'upstairs' && o.kind !== 'downstairs')) continue;
        if (Math.hypot((x + 0.5) * TILE - p.x, (y + 0.5) * TILE - p.y) > 56) continue;
        if (o.kind === 'upstairs' || o.kind === 'downstairs') {
          const up = o.kind === 'upstairs';
          if (up) p.layer = 2;
          else delete p.layer;
          p.x = (x + 0.5) * TILE;
          p.y = (y + 0.5) * TILE;
          p.viewing = 0;
          p.storage = 0;
          p.search = null;
          this.pop(p, up ? '2 階へ上がった — 感染体は階段を上がってこない' : '1 階へ下りた', '#e0cfa8');
          return true;
        }
        const down = !p.layer;
        p.layer = down ? 1 : 0;
        if (!p.layer) delete p.layer;
        p.x = (x + 0.5) * TILE;
        p.y = (y + 0.5) * TILE;
        p.viewing = 0;
        p.storage = 0;
        p.search = null;
        this.pop(p, down ? (o.kind === 'stairs' ? '地下鉄の駅へ降りた — 暗い。線路は遠くまで続いている' : '下水道へ降りた — 暗く、下水のガスで汚染が上がる') : '地上へ出た', down ? '#9fb0c8' : '#e0cfa8', 'door' as SoundKey);
        if (down) this.run.underground = true;
        return true;
      }
    return false;
  }
  /** 設計図で覚えたレシピ（全員で共有） */
  known = new Set<string>();
  /** 設計図を読む：まだ覚えていない、今の段階で覚えられるレシピを 1 つ覚える */
  private readBlueprint(p: SimPlayer, idx: number): void {
    const s = p.bag[idx];
    if (!s || s.id !== 'blueprint') return;
    const cands = BLUEPRINTS.filter((r) => !this.known.has(r.id) && bpTierOpen(r.bp!, this.known));
    if (!cands.length) {
      const left = BLUEPRINTS.filter((r) => !this.known.has(r.id)).length;
      return this.pop(p, left ? '今の研究では読み解けない（前の段階をもっと覚える）' : 'すべての設計図を覚えている — 商人に売れる', '#c9a85a', 'error');
    }
    // 開いている段階のどれか（研究が進むほど上の段階も出る）
    const r = cands[Math.floor(Math.random() * cands.length)];
    s.n--;
    if (s.n <= 0) p.bag[idx] = null;
    this.known.add(r.id);
    const n = this.known.size;
    const next = [2, 3].find((t) => !bpTierOpen(t, new Set([...this.known].filter((k) => k !== r.id))) && bpTierOpen(t, this.known));
    this.events.push({ k: 'feed', cat: 'up', t: `${p.name} が設計図を読み解いた：${r.name}（研究 ${n}/${BLUEPRINTS.length}・全員が作業台で作れる）${next ? ` — 研究の段階 ${next} が開いた！` : ''}`, c: '#c9e08a', snd: 'level' });
    this.gainXp(p, 0, 10);
  }
  /** 謎の放送：手がかりの文と、隠された箱 */
  bcs: Broadcast[] = [];
  private bcSeq = 0;
  private bcAt = -1;
  private bcObj = 0;
  /** 毎朝：2 日に 1 度くらい、昼のどこかで放送が流れる */
  private bcMorning(): void {
    if (this.day >= 2 && (this.day % 2 === 0 || Math.random() < 0.25)) this.bcAt = 9 * 60 + Math.floor(Math.random() * 7 * 60);
  }
  private updateBroadcast(): void {
    if (this.bcAt < 0 || this.phase !== 'day' || this.minute() < this.bcAt) return;
    this.bcAt = -1;
    this.makeBroadcast();
  }
  /** 放送を 1 つ作る（隠し場所に箱を置いて、手がかりの文を流す）。作れたら true */
  makeBroadcast(force?: BcKind): boolean {
    const kinds: BcKind[] = force ? [force] : (['near', 'near', 'mark', 'bridge', 'corner', 'below', 'upstairs'] as BcKind[]).sort(() => Math.random() - 0.5);
    const free = (W: TileWorld<SimObj>, x: number, y: number) => W.inBounds(x, y) && !W.solid(x, y) && !W.objAt(x, y) && W.terrainAt(x, y) !== T_SHALLOW;
    const nameCount = new Map<string, number>();
    for (const l of this.world.locations) nameCount.set(l.name, (nameCount.get(l.name) ?? 0) + 1);
    // 名前が 1 つだけの施設（どこのことか分かるように）
    const locs = this.world.locations.filter((l) => l.kind !== 'base' && l.tier >= 1 && l.tier <= 3 && Math.hypot(l.x - BASE_TX, l.y - BASE_TY) > 15 && nameCount.get(l.name) === 1);
    const pickLoc = () => locs[Math.floor(Math.random() * locs.length)];
    const DIRS: [string, number, number][] = [['北', 0, -1], ['南', 0, 1], ['東', 1, 0], ['西', -1, 0]];
    for (const kind of kinds) {
      for (let t = 0; t < 30; t++) {
        let at: [number, number] | null = null;
        let layer = 0;
        let v: { a: string; b?: string; n?: number; c?: string } | null = null;
        if (kind === 'near') {
          const l = pickLoc();
          const [b, dx, dy] = DIRS[Math.floor(Math.random() * 4)];
          const n = 4 + Math.floor(Math.random() * 6);
          const cx = Math.floor(l.x + l.w / 2) + dx * (Math.floor(l.w / 2) + n);
          const cy = Math.floor(l.y + l.h / 2) + dy * (Math.floor(l.h / 2) + n);
          if (free(this.world, cx, cy)) {
            at = [cx, cy];
            v = { a: l.name, b, n };
          }
        } else if (kind === 'mark') {
          // 同じ名前の目印が他にあると、どれのことか分からないので使わない
          const uniq = this.world.landmarks.filter((q) => this.world.landmarks.filter((r) => r.name === q.name).length === 1);
          const lm = uniq[Math.floor(Math.random() * uniq.length)];
          if (lm) {
            const a = Math.floor(Math.random() * 8) * (Math.PI / 4);
            const n = 6 + Math.floor(Math.random() * 7);
            const cx = Math.round(lm.x + Math.cos(a) * n);
            const cy = Math.round(lm.y + Math.sin(a) * n);
            if (free(this.world, cx, cy)) {
              at = [cx, cy];
              v = { a: lm.name, b: dir8(cx - lm.x, cy - lm.y), n };
            }
          }
        } else if (kind === 'bridge') {
          const bs = this.world.features.bridges.filter((q) => !q.broken);
          const br = bs[Math.floor(Math.random() * bs.length)];
          if (br) {
            const end = Math.random() < 0.5;
            const cx = br.horiz ? (end ? br.x + br.w + 1 : br.x - 2) : br.x + Math.floor(br.w / 2) + (Math.random() < 0.5 ? -2 : 2);
            const cy = br.horiz ? br.y + Math.floor(br.h / 2) + (Math.random() < 0.5 ? -2 : 2) : end ? br.y + br.h + 1 : br.y - 2;
            if (free(this.world, cx, cy)) {
              at = [cx, cy];
              v = { a: br.name, b: dir8(cx - (br.x + br.w / 2), cy - (br.y + br.h / 2)) };
            }
          }
        } else if (kind === 'corner') {
          const l = pickLoc();
          const cs: [string, number, number][] = [['北西', l.x + 1, l.y + 1], ['北東', l.x + l.w - 2, l.y + 1], ['南西', l.x + 1, l.y + l.h - 2], ['南東', l.x + l.w - 2, l.y + l.h - 2]];
          const [c, cx, cy] = cs[Math.floor(Math.random() * 4)];
          for (let r = 0; r < 3 && !at; r++)
            for (let dy = -r; dy <= r && !at; dy++)
              for (let dx = -r; dx <= r && !at; dx++) {
                const x = cx + dx * Math.sign(l.x + l.w / 2 - cx);
                const y = cy + dy * Math.sign(l.y + l.h / 2 - cy);
                if (this.world.buildingAt(x, y) && free(this.world, x, y)) at = [x, y];
              }
          if (at) v = { a: l.name, c };
        } else if (kind === 'below') {
          const l = pickLoc();
          const cx = Math.floor(l.x + l.w / 2);
          const cy = Math.floor(l.y + l.h / 2);
          let bd = 11;
          for (let y = cy - 10; y <= cy + 10; y++)
            for (let x = cx - 10; x <= cx + 10; x++) {
              const d = Math.hypot(x - cx, y - cy);
              if (d < bd && free(this.under, x, y)) {
                bd = d;
                at = [x, y];
              }
            }
          if (at) {
            layer = 1;
            v = { a: l.name };
          }
        } else if (kind === 'upstairs') {
          const ups = [...this.world.objects.values()].filter((o) => o.kind === 'upstairs');
          const u = ups[Math.floor(Math.random() * ups.length)];
          const l = u && locationAt(this.world.locations, u.tx, u.ty);
          if (u && l && nameCount.get(l.name) === 1)
            for (let k = 0; k < 40 && !at; k++) {
              const x = u.tx + Math.floor((Math.random() - 0.5) * 12);
              const y = u.ty + Math.floor((Math.random() - 0.5) * 10);
              if (free(this.upper, x, y) && Math.hypot(x - u.tx, y - u.ty) > 1.5) {
                at = [x, y];
                layer = 2;
                v = { a: l.name };
              }
            }
        }
        if (!at || !v) continue;
        const W = layer === 1 ? this.under : layer === 2 ? this.upper : this.world;
        const id = layer === 1 ? UNDER_ID + 15000 + this.bcObj++ : layer === 2 ? UPPER_ID + 15000 + this.bcObj++ : this.nextObjId++;
        const o: SimObj = { id, kind: 'crate', tx: at[0], ty: at[1], hp: 1, maxHp: 1, ready: 1, regrowT: 0 };
        W.setObj(o);
        this.changed.add(id);
        const c = emptyBag(8);
        addItem(c, 'upkit', 1);
        addItem(c, 'blueprint', 1);
        addItem(c, Math.random() < 0.5 ? 'ammo762ap' : 'ammo9ap', 15);
        addItem(c, 'valuables', 2);
        addItem(c, (['stim', 'abx', 'medkit', 'tools'] as ItemId[])[Math.floor(Math.random() * 4)], 1);
        if (Math.random() < 0.5) {
          const wid = (['rifle', 'dmr', 'shotgun', 'hunting', 'smg'] as WeaponId[])[Math.floor(Math.random() * 5)];
          addItem(c, wid, 1, { mag: 0, ...rollQuality(2 + (Math.random() < 0.3 ? 1 : 0)) });
        } else addItem(c, ATTACHMENTS[Math.floor(Math.random() * ATTACHMENTS.length)], 1);
        this.contents.set(id, c);
        const tpls = TEMPLATES[kind];
        const tpl = Math.floor(Math.random() * tpls.length);
        const bc: Broadcast = { id: this.bcSeq++, kind, tpl, text: fill(tpls[tpl], v), crate: id, layer, tx: at[0], ty: at[1], day: this.day };
        this.bcs.push(bc);
        // 古い放送：誰も見つけなかった箱は片づける（増え続けないように）
        if (this.bcs.length > 12) this.dropBcCrate(this.bcs.shift()!);
        this.events.push({ k: 'feed', cat: 'info', t: `📻 謎の放送：${bc.text}`, c: '#d8b8f0', snd: 'alarm' });
        return true;
      }
    }
    return false;
  }
  private dropBcCrate(bc: Broadcast): void {
    const W = bc.layer === 1 ? this.under : bc.layer === 2 ? this.upper : this.world;
    const o = W.objects.get(bc.crate);
    if (!o || !o.ready || this.players.some((p) => p.viewing === o.id || Math.hypot(p.x - (o.tx + 0.5) * TILE, p.y - (o.ty + 0.5) * TILE) < 700)) return;
    W.removeObj(o.id);
    this.contents.delete(o.id);
    this.changed.delete(o.id);
    this.removed.push(o.id);
  }
  /** 放送の箱を開けた */
  private bcFound(p: SimPlayer, id: number): void {
    const bc = this.bcs.find((q) => q.crate === id && !q.found);
    if (!bc) return;
    bc.found = true;
    for (const q of this.players) if (q.status === 'alive') this.gainXp(q, 0, 25);
    this.events.push({ k: 'banner', t: '放送の場所を見つけた', s: `${p.name} が手がかりの箱を開けた — 中に良い物がある`, c: '#d8b8f0', snd: 'clear' });
  }
  /** 感染と治療薬：lab＝研究施設を知らせた・made＝治療薬を送信した */
  cure = { lab: false, made: false };
  private cureT = 0;
  /** 噛まれた：感染が始まる（すでに感染していれば進む） */
  private bite(p: SimPlayer, z: SimZombie): void {
    const ch = z.elite ? 0.2 : z.type === 'crawler' || z.type === 'runner' ? 0.1 : z.type === 'titan' ? 0 : 0.06;
    if (Math.random() >= ch) return;
    const before = p.inf ?? 0;
    p.inf = Math.min(99, before + (before > 0 ? 10 : 5));
    if (before <= 0) this.events.push({ k: 'feed', cat: 'danger', t: `${p.name} が噛まれた — 感染した！ 放っておくと進んで倒れる。抗生物質（病院・作業台で薬品2・薬草2）で抑えられる`, c: '#e05a5a', id: p.id, snd: 'alarm' });
  }
  /** 感染の進行（ホストが毎ステップ） */
  private updateInfection(p: SimPlayer, dt: number): void {
    const inf = p.inf ?? 0;
    if (inf <= 0 || p.status !== 'alive') return;
    if ((p.abxT ?? 0) > 0) {
      p.abxT = Math.max(0, (p.abxT ?? 0) - dt);
      return;
    }
    // 手当てしないと、約 1 日と少しで倒れる
    const next = inf + (100 / (CYCLE_SECONDS * 1.2)) * dt;
    for (const [lv, msg] of [[25, '熱っぽい'], [50, '咳が止まらない'], [75, '体が言うことをきかない — HP が減っていく']] as const)
      if (inf < lv && next >= lv) this.events.push({ k: 'feed', cat: 'danger', t: `${p.name}：感染 ${lv}% — ${msg}。抗生物質で抑えろ`, c: '#e05a5a', id: p.id, snd: lv >= 75 ? 'alarm' : undefined });
    p.inf = next;
    if (next >= 75) p.hp = Math.max(Math.min(p.hp, p.maxHp * 0.25), p.hp - 0.4 * dt);
    if (next >= 100) {
      p.inf = 40;
      // 仲間がいればダウン（助け起こしてもらう）。ひとりなら死なずに、HP 10・へとへとで意識を取り戻す
      const ally = this.players.some((q) => q !== p && q.status === 'alive' && !q.away);
      if (ally) {
        this.events.push({ k: 'feed', cat: 'danger', t: `${p.name} が感染で倒れた…`, c: '#e05a5a', snd: 'alarm' });
        this.downPlayer(p);
      } else {
        p.hp = Math.min(p.hp, 10);
        p.fatigue = 100;
        p.stamina = 0;
        this.events.push({ k: 'feed', cat: 'danger', t: `${p.name} は感染で意識を失いかけた — HP 10。抗生物質で抑えろ`, c: '#e05a5a', snd: 'alarm' });
      }
    }
  }
  /** 研究施設：治療薬の研究データがある（見張りは手強い） */
  private newLabSite(): void {
    const used = new Set([...this.sites, ...this.rsites].map((x) => `${x.tx},${x.ty}`));
    const cands = this.world.locations
      .map((l, i) => ({ l, i }))
      .filter(({ l }) => l.kind !== 'base' && l.kind !== 'ruin' && l.tier >= 2)
      .sort((a, b) => (a.l.kind === 'hospital' ? -3 : a.l.kind === 'military' || a.l.kind === 'police' ? -1.5 : 0) - (b.l.kind === 'hospital' ? -3 : b.l.kind === 'military' || b.l.kind === 'police' ? -1.5 : 0) + Math.abs(a.l.tier - 3) - Math.abs(b.l.tier - 3) + (Math.random() - 0.5) * 0.9);
    for (const { l, i } of cands) {
      const spot = this.crateSpot(i);
      if (!spot || used.has(`${spot[0]},${spot[1]}`)) continue;
      const o: SimObj = { id: this.nextObjId++, kind: 'mcrate', tx: spot[0], ty: spot[1], hp: 1, maxHp: 1, ready: 1, regrowT: 0 };
      this.world.setObj(o);
      this.changed.add(o.id);
      const c = emptyBag(8);
      addItem(c, 'labdata', 1);
      addItem(c, 'sample', 1);
      addItem(c, 'abx', 2);
      addItem(c, 'chem', 2);
      this.contents.set(o.id, c);
      this.rsites.push({ id: this.siteSeq++, kind: 'lab', name: `${l.name}の研究施設`, tx: spot[0], ty: spot[1], crate: o.id, guards: false });
      return;
    }
  }
  /** 毎朝：研究施設の知らせ・研究データを失くしたら置き直す（進行不能にしない） */
  private checkCure(): void {
    if (this.cure.made || this.day < 6) return;
    const lost = !this.partExists('labdata') && !this.partExists('cure');
    if (!this.cure.lab || (lost && !this.rsites.some((x) => x.kind === 'lab' && !x.done))) {
      this.rsites = this.rsites.filter((x) => x.kind !== 'lab');
      this.newLabSite();
      this.events.push({
        k: 'feed',
        cat: 'info',
        t: this.cure.lab ? '無線：研究データの写しが別の研究施設にある（地図に◆）' : '無線：「治療薬の研究をしていた施設がある。研究データと感染体の検体 3 つ（精鋭・巨像・酸を吐く者から採れる）があれば、作業台で治療薬が作れる」（地図に◆）',
        c: '#7fe0c0',
        snd: 'alarm',
      });
      this.cure.lab = true;
    }
  }
  /** 無線で治療薬の製法を送信 → もう 1 つのエンディング */
  private sendCure(p: SimPlayer): boolean {
    if (this.cure.made || this.cureT > 0) return false;
    if (countItem(p.bag, 'cure') + countItem(this.storage.shared, 'cure') < 1) return false;
    this.payCost(p, { cure: 1 });
    this.cure.made = true;
    this.cureT = 7;
    this.events.push({ k: 'banner', t: '治療薬の製法を送信した', s: `${p.name} が無線で世界へ — 感染は終わりに向かう。生き延びた！`, c: '#7fe0c0', snd: 'clear' });
    return true;
  }
  /** 自動タレット：近い感染体を撃つ。共有倉庫の 9mm 弾を使う */
  private turretT = 0;
  private turretShots = 0;
  private turretDry = false;
  private updateTurrets(dt: number): void {
    if ((this.turretT -= dt) > 0) return;
    this.turretT = 0.5;
    let any = false;
    for (const o of this.world.objects.values()) {
      if (o.kind !== 'turret' || o.hp <= 0) continue;
      any = true;
      const x = (o.tx + 0.5) * TILE;
      const y = (o.ty + 0.5) * TILE;
      let best: SimZombie | null = null;
      let bd = 9 * TILE;
      for (const z of this.zombies) {
        if (z.dead) continue;
        const d = Math.hypot(z.x - x, z.y - y);
        if (d < bd && this.world.lineWalkable(x, y, z.x, z.y)) {
          bd = d;
          best = z;
        }
      }
      if (!best) continue;
      // 2 発ごとに 9mm 弾を 1 つ使う
      if (this.turretShots % 2 === 0) {
        if (countItem(this.storage.shared, 'ammo9') < 1) {
          if (!this.turretDry) this.events.push({ k: 'feed', cat: 'danger', t: '自動タレットの弾切れ — 共有倉庫に 9mm 弾を入れろ', c: '#e0a060' });
          this.turretDry = true;
          continue;
        }
        removeItem(this.storage.shared, 'ammo9', 1);
        this.storage.ver++;
      }
      this.turretDry = false;
      this.turretShots++;
      const a = Math.atan2(best.y - y, best.x - x);
      this.events.push({ k: 'tshot', x, y, a: r2(a), id: o.id });
      this.damageZombie(best, 24, -1, Math.cos(a), Math.sin(a), 60, false);
      this.makeNoise(x, y, 380, false);
    }
    if (!any) this.turretT = 2;
  }
  /** プレイヤーを拠点の焚き火のそばに加える（開始時・途中参加） */
  private joinPlayer(lp: LobbyPlayer, a: number): SimPlayer {
    const cx = (CAMPFIRE_TILE.x + 0.5) * TILE;
    const cy = (CAMPFIRE_TILE.y + 0.5) * TILE;
    const p: SimPlayer = {
      id: lp.id,
      name: lp.name,
      x: cx - 60 + Math.cos(a) * 40,
      y: cy - 60 + Math.sin(a) * 40,
      bodyAngle: 0,
      aim: 0,
      hp: PLAYER.maxHp,
      maxHp: PLAYER.maxHp,
      hunger: 100,
      tut: 0,
      status: 'alive',
      downTimer: 0,
      reviveProgress: 0,
      tool: Tool.Secondary,
      bag: emptyBag(),
      prim: null,
      sec: null,
      reloadT: 0,
      shots: 0,
      swings: 0,
      kills: 0,
      searchId: 0,
      searchP: 0,
      viewing: 0,
      storage: 0,
      ack: 0,
      dashTime: 0,
      dashCd: 0,
      dashDx: 0,
      dashDy: 0,
      stamina: PLAYER.maxStamina,
      staminaDelay: 0,
      queue: [],
      fire: false,
      revive: false,
      tx: 0,
      ty: 0,
      fireCd: 0,
      swingCd: 0,
      warnCd: 0,
      useCd: 0,
      idle: 0,
      reloadSlot: '',
      search: null,
      stepNoiseT: 0,
      stimT: 0,
      tox: 0,
      toxWarn: 0,
      coughT: 0,
      xp: sanitizeProfile(lp.prof).xp,
      job: sanitizeProfile(lp.prof).job ?? 'none',
      lv: [],
      heat: 0,
    };
    p.lv = p.xp.map(levelOf);
    this.applySkills(p);
    p.stamina = p.stmMax ?? PLAYER.maxStamina;
    this.giveStarterKit(p);
    this.jobKit(p);
    this.players.push(p);
    if (!this.storage.personal[p.id]) this.storage.personal[p.id] = emptyBag(STORAGE_SIZES[this.base.storage]?.personal ?? STORAGE_SIZES[0].personal);
    return p;
  }

  /** 途中から参加した人を加える（ホスト）。もういれば何もしない */
  addLatePlayer(lp: LobbyPlayer): boolean {
    if (this.players.some((q) => q.id === lp.id)) return false;
    const p = this.joinPlayer(lp, Math.random() * Math.PI * 2);
    this.events.push({ k: 'feed', cat: 'ally', t: `${p.name} が途中から参加した（拠点の焚き火のそば）`, c: '#9fc48a', snd: 'level' });
    return true;
  }

  /** 世界の変化：毎朝、火事・停電・洪水・縄張りが起き、日を追って広がる・収まる */
  private zoneSeq = 1;
  private zoneT = 0;
  private worldChanges(): void {
    const z = this.world.zones;
    const name = (q: WZone) => `${directionName(q.x, q.y)}`;
    for (const q of z) {
      q.age++;
      if (q.kind === 'fire') {
        if (q.age >= 3) {
          q.kind = 'burnt';
          q.age = 0;
          this.events.push({ k: 'feed', cat: 'info', t: `${name(q)}の火事が燃え尽きた（焼け跡は何も残っていない）`, c: '#aab4c8' });
        } else {
          q.r = Math.min(16, q.r + 3);
          this.burnZone(q);
          this.events.push({ k: 'feed', cat: 'danger', t: `${name(q)}の火事が燃え広がった（半径 ${q.r}m）`, c: '#e0803a' });
        }
      } else if (q.kind === 'nest') {
        if ((q.kills ?? 0) >= 12) {
          q.r -= 4;
          q.kills = 0;
          this.events.push({ k: 'feed', cat: 'up', t: q.r <= 3 ? `${name(q)}の感染体の縄張りを潰した` : `${name(q)}の感染体の縄張りが縮んだ`, c: '#9fd07f' });
        } else {
          q.r = Math.min(18, q.r + 2);
          this.events.push({ k: 'feed', cat: 'danger', t: `${name(q)}の感染体の縄張りが広がった（中で 12 体倒すと縮む）`, c: '#c08af0' });
        }
      }
    }
    this.world.zones = z.filter((q) => !(q.kind === 'burnt' && q.age >= 6) && !(q.kind === 'blackout' && q.age >= 4) && !(q.kind === 'flood' && q.age >= 2) && !(q.kind === 'nest' && q.r <= 3));
    if (this.day < 3 || Math.random() > 0.6) return;
    const has = (k: WZone['kind']) => this.world.zones.filter((q) => q.kind === k).length;
    const kinds = (['fire', 'blackout', 'flood', 'nest'] as const).filter((k) => has(k) < (k === 'fire' || k === 'flood' ? 1 : 2));
    if (!kinds.length) return;
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    // 火事・縄張りは広がるので、拠点から十分離れた所に（広がっても拠点に届かない）
    const far = (x: number, y: number) => Math.hypot(x - BASE_TX, y - BASE_TY) > (kind === 'fire' || kind === 'nest' ? 40 : 22);
    let at: [number, number] | null = null;
    for (let t = 0; t < 200 && !at; t++) {
      if (kind === 'flood') {
        const x = 4 + Math.floor(Math.random() * (MAP_W - 8));
        const y = 4 + Math.floor(Math.random() * (MAP_H - 8));
        if (this.world.terrainAt(x, y) === T_WATER && far(x, y)) at = [x, y];
      } else {
        const ls = this.world.locations.filter((l) => l.kind !== 'base' && l.tier >= (kind === 'nest' ? 2 : 1) && far(l.x, l.y));
        const l = ls[Math.floor(Math.random() * ls.length)];
        if (l) at = [Math.floor(l.x + l.w / 2), Math.floor(l.y + l.h / 2)];
      }
    }
    if (!at) return;
    const q: WZone = { id: this.zoneSeq++, kind, x: at[0], y: at[1], r: kind === 'fire' ? 5 : kind === 'blackout' ? 14 : kind === 'flood' ? 9 : 8, age: 0 };
    this.world.zones.push(q);
    if (kind === 'fire') this.burnZone(q);
    const msg = kind === 'fire' ? `${name(q)}で火事 — 燃え広がり、中の入れ物は焼ける。近づくとやけどする` : kind === 'blackout' ? `${name(q)}で停電 — 夜は感染体が多くなる（4 日）` : kind === 'flood' ? `${name(q)}の川があふれた — 水に浸かった所は歩きにくい（2 日）` : `${name(q)}に感染体の縄張りができた — 中は感染体が多く、日ごとに広がる`;
    this.events.push({ k: 'feed', cat: 'danger', t: `無線：${msg}（地図に印）`, c: kind === 'fire' ? '#e0803a' : kind === 'flood' ? '#6fb0f0' : kind === 'nest' ? '#c08af0' : '#aab4c8', snd: 'alarm' });
  }
  /** 火事の範囲の入れ物は焼ける */
  private burnZone(q: WZone): void {
    for (const o of this.world.objects.values()) {
      if (!CONTAINER_KINDS.has(o.kind) || o.kind === 'box' || o.kind === 'safe') continue;
      if ((o.tx - q.x) ** 2 + (o.ty - q.y) ** 2 > q.r * q.r) continue;
      if (this.jobs.some((j) => j.crate === o.id) || [...this.sites, ...this.rsites].some((st) => st.crate === o.id)) continue;
      this.contents.delete(o.id);
      if (o.ready) {
        o.ready = 0;
        o.regrowT = CYCLE_SECONDS * 6;
        this.changed.add(o.id);
      }
    }
  }
  /** 火事の熱（1 秒ごと） */
  private updateZones(dt: number): void {
    if (!this.world.zones.length || (this.zoneT -= dt) > 0) return;
    this.zoneT = 1;
    for (const q of this.world.zones) {
      if (q.kind !== 'fire') continue;
      const R = q.r * TILE;
      const cx = (q.x + 0.5) * TILE;
      const cy = (q.y + 0.5) * TILE;
      for (const p of this.players) {
        if (p.status !== 'alive' || p.veh !== undefined || p.layer || inBase(p.x, p.y) || Math.hypot(p.x - cx, p.y - cy) > R) continue;
        this.damagePlayer(p, 5);
        this.pop(p, '火事！ 熱い — 離れろ', '#e0803a');
      }
      for (const zz of this.zombies) if (!zz.dead && zz.type !== 'titan' && Math.hypot(zz.x - cx, zz.y - cy) <= R) this.damageZombie(zz, 10, -1, 0, 0, 0, true);
    }
  }
  /** そのチャンクの感染体の多さ（停電の夜・縄張り） */
  private zoneDensity(tx: number, ty: number): number {
    if (!this.world.zones.length) return 1;
    let m = 1;
    if (zoneAt(this.world.zones, tx, ty, 'nest')) m *= 2;
    if (this.phase === 'night' && zoneAt(this.world.zones, tx, ty, 'blackout')) m *= 1.6;
    return m;
  }
  /** 拠点の生存者（survivors と同じ並び）と士気 */
  people: Person[] = [];
  morale = 60;
  moraleAdd(d: number, why?: string): void {
    if (!this.people.length) return;
    const b = this.morale;
    this.morale = Math.max(0, Math.min(100, Math.round(b + d)));
    if (why && this.morale !== b) this.events.push({ k: 'feed', cat: 'info', t: `拠点の士気 ${d > 0 ? '+' : ''}${this.morale - b}（${this.morale}）— ${why}`, c: d > 0 ? '#9fd07f' : '#e0a060' });
  }
  /** 毎朝：生存者が食べ、性格・相性で士気が変わる */
  private peopleMorning(): void {
    if (!this.people.length) return;
    const box = [...this.world.objects.values()].find((o) => o.kind === 'box');
    const bc = box ? this.contents.get(box.id) : undefined;
    const r = moraleMorning(this.people, bc ? [this.storage.shared, bc] : [this.storage.shared], this.winter(), this.morale);
    this.storage.ver++;
    if (this.base.housing) {
      r.d += this.base.housing * 2;
      r.why.push(`住居 +${this.base.housing * 2}`);
    }
    this.moraleAdd(r.d);
    this.events.push({ k: 'feed', cat: r.hungry ? 'danger' : 'info', t: `拠点の生存者 ${this.people.length} 人が朝ごはん（共有倉庫・収納箱から ${r.eaten} 食）— 士気 ${this.morale}${r.why.length ? `：${r.why.join('・')}` : ''}`, c: r.hungry ? '#e0a060' : '#9fd0f0' });
  }
  /** 頼みごと：今日の依頼の一覧に入る（無線で報告） */
  private peopleAsk(): void {
    if (!this.people.length || Math.random() > 0.5) return;
    const radio = [...this.world.objects.values()].find((o) => o.kind === 'radio');
    const baseIdx = this.world.locations.findIndex((l) => l.kind === 'base');
    if (!radio || baseIdx < 0) return;
    const who = Math.floor(Math.random() * this.people.length);
    const pp = this.people[who];
    const item: ItemId = Math.random() < 0.5 ? pp.like : ASK_ITEMS[Math.floor(Math.random() * ASK_ITEMS.length)];
    const need = item === 'valuables' || item === 'medkit' || item === 'coat' ? 1 : 2;
    this.jobs.push({ id: this.jobSeq++, kind: 'fetch', ask: who, title: `${pp.name}（${ROLE_NAME[pp.role] ?? ''}）の頼み：${ITEMS[item].name}×${need}`, desc: '拠点の生存者の頼みごと。無線で渡すと士気が上がり、お礼がもらえる', loc: baseIdx, tx: radio.tx, ty: radio.ty, item, need, tier: 1, dist: 0, day: this.day });
    this.events.push({ k: 'feed', cat: 'info', t: `${pp.name}（${TRAIT_NAME[pp.trait]}）の頼みごと：「${ITEMS[item].name}を ${need} つ持ってきてくれないか」— 今日の依頼の一覧に入った`, c: '#9fd0f0' });
  }
  /** 勢力との関係（商人 m・略奪者 r・軍の残党 a） */
  rep: Rep = { ...START_REP };
  private tradeGain = 0;
  /** 略奪者の襲撃：予告（払えば止まる）→ 15 時に来る → 拠点のそばに居座ると倉庫から奪う */
  raid: { stage: 'demand' | 'coming'; amount: number; t: number } | null = null;
  repAdd(k: keyof Rep, d: number, why?: string): void {
    const before = this.rep[k];
    this.rep[k] = clampRep(before + d);
    if (why && this.rep[k] !== before) {
      const name = k === 'm' ? '商人' : k === 'r' ? '略奪者' : '軍の残党';
      this.events.push({ k: 'feed', cat: 'info', t: `${why} — ${name}との関係 ${d > 0 ? '+' : ''}${this.rep[k] - before}（${this.rep[k]}）`, c: d > 0 ? '#9fd07f' : '#e0a060' });
    }
  }
  /** 取引ごとに商人との関係が上がる（1 回の訪問で +8 まで） */
  private tradeRep(): void {
    if (this.tradeGain >= 8) return;
    this.tradeGain++;
    this.repAdd('m', 1);
  }
  /** 毎朝：略奪者の予告・贈り物、軍の物資投下 */
  private factionMorning(): void {
    if (this.raid) this.endRaid(false);
    if (!this.raid && Math.random() < raidChance(this.rep.r, this.day)) {
      this.raid = { stage: 'demand', amount: tribute(this.day), t: 0 };
      this.events.push({ k: 'feed', cat: 'danger', t: `略奪者から無線：「15 時までに 💰${this.raid.amount} を無線で払え。払わなければ拠点の物資をいただく」— 払うか、迎え撃つか`, c: '#e0583e', snd: 'alarm' });
    }
    const box = [...this.world.objects.values()].find((o) => o.kind === 'box');
    if (this.rep.r >= 30 && Math.random() < 0.35 && box) {
      const c = this.contents.get(box.id);
      if (c) {
        addItem(c, Math.random() < 0.5 ? 'ammo9' : 'shells', 20);
        addItem(c, 'scrap', 6);
        this.events.push({ k: 'feed', cat: 'loot', t: '略奪者が拠点の収納箱に「挨拶」の品を置いていった', c: '#e0c060' });
      }
    }
    const every = this.rep.a >= 60 ? 2 : this.rep.a >= 30 ? 4 : 0;
    if (every && this.day % every === 0) this.militaryDrop(this.rep.a >= 60);
  }
  /** 軍の支援：拠点の中に物資を投下 */
  militaryDrop(big: boolean): void {
    for (let t = 0; t < 40; t++) {
      const tx = CAMPFIRE_TILE.x - 3 + Math.floor(Math.random() * 7);
      const ty = CAMPFIRE_TILE.y - 4 + Math.floor(Math.random() * 6);
      if (this.world.solid(tx, ty) || this.world.objAt(tx, ty)) continue;
      const o: SimObj = { id: this.nextObjId++, kind: 'drop', tx, ty, hp: 1, maxHp: 1, ready: 1, regrowT: 0 };
      this.world.setObj(o);
      this.changed.add(o.id);
      const c = emptyBag(8);
      addItem(c, 'ammo9', 30);
      addItem(c, 'ammo762', 20);
      addItem(c, 'medkit', 1);
      addItem(c, 'mre', 2);
      if (big) {
        addItem(c, Math.random() < 0.5 ? 'ammo762ap' : 'ammo9ap', 15);
        addItem(c, 'upkit', 1);
        addItem(c, 'stim', 1);
      }
      this.contents.set(o.id, c);
      this.events.push({ k: 'banner', t: '軍の物資投下', s: `軍の残党が拠点に${big ? 'たっぷりの' : ''}補給を落としていった（信頼 ${this.rep.a}）`, c: '#9fc48a', snd: 'clear' });
      return;
    }
  }
  /** 略奪者に払う（無線） */
  private payTribute(p: SimPlayer): boolean {
    if (this.raid?.stage !== 'demand') return false;
    const have = this.players.reduce((a, q) => a + (q.coin ?? 0), 0);
    if ((p.coin ?? 0) < this.raid.amount) {
      this.pop(p, `略奪者への支払い：💰${this.raid.amount} 必要（所持 ${p.coin ?? 0}${have > (p.coin ?? 0) ? '・仲間に払ってもらうこともできる' : ''}）— 払わないなら迎え撃て`, '#e0a060', 'error');
      return false;
    }
    p.coin = (p.coin ?? 0) - this.raid.amount;
    this.raid = null;
    this.repAdd('r', 15, `${p.name} が略奪者に支払った — 今日の襲撃はない`);
    return true;
  }
  private startRaid(): void {
    if (!this.raid) return;
    this.raid.stage = 'coming';
    this.raid.t = 0;
    const cx = (CAMPFIRE_TILE.x + 0.5) * TILE;
    const cy = (CAMPFIRE_TILE.y + 0.5) * TILE;
    const n = Math.min(7, 3 + Math.floor(this.day / 5));
    const a0 = Math.random() * Math.PI * 2;
    let made = 0;
    for (let t = 0; t < 80 && made < n; t++) {
      const a = a0 + (Math.random() - 0.5) * 0.8;
      const d = 750 + Math.random() * 250;
      const x = cx + Math.cos(a) * d;
      const y = cy + Math.sin(a) * d;
      if (this.world.solid(Math.floor(x / TILE), Math.floor(y / TILE)) || inBase(x, y)) continue;
      const z = this.spawnZombie('soldier', x, y);
      z.rd = true;
      z.keep = true;
      z.hp = z.maxHp = z.maxHp * 1.2;
      z.state = 'chase';
      z.stateT = 999;
      z.targetX = cx;
      z.targetY = cy;
      made++;
    }
    this.flowTimer = 0;
    this.events.push({ k: 'banner', t: '略奪者の襲撃', s: `${made} 人が拠点に向かってくる — 拠点のそばに居座られると、共有倉庫から物資を奪われる`, c: '#e0583e', snd: 'horde' });
  }
  /** 襲撃の終わり：stolen＝奪われた */
  private endRaid(stolen: boolean): void {
    for (const z of this.zombies) if (z.rd) z.dead = true;
    if (this.raid?.stage === 'coming' && !stolen) {
      this.events.push({ k: 'feed', cat: 'up', t: '略奪者を追い払った', c: '#9fd07f', snd: 'clear' });
      this.moraleAdd(5, '略奪者を追い払った');
    }
    this.raid = null;
  }
  private updateRaid(dt: number): void {
    const r = this.raid;
    if (!r) return;
    if (r.stage === 'demand') {
      if (this.phase === 'day' && this.minute() >= 15 * 60) this.startRaid();
      return;
    }
    const left = this.zombies.filter((z) => z.rd && !z.dead);
    if (!left.length) return this.endRaid(false);
    if (this.minute() >= 22 * 60 || this.phase === 'night' && this.minute() < 12 * 60) return this.endRaid(false);
    // 誰か 1 人でも拠点のすぐそばにいると、時間がたつと奪われる
    const cx = (BASE_TX + 0.5) * TILE;
    const cy = (BASE_TY + 0.5) * TILE;
    // 拠点に誰もいなければ、居座られたものとして時間が進む（留守中の襲撃）
    const home = this.players.some((q) => q.status === 'alive' && Math.hypot(q.x - cx, q.y - cy) < 1500);
    if (!home || left.some((z) => Math.hypot(z.x - cx, z.y - cy) < 560)) r.t += home ? dt : dt * 0.5;
    if (r.t >= 20) {
      const got: string[] = [];
      const st = this.storage.shared;
      for (let k = 0; k < 4; k++) {
        // 救助無線の部品は持っていかない（進行不能にしない）
        const idx = st.map((x, i) => (x && !x.id.startsWith('rpart') && x.id !== 'labdata' && x.id !== 'cure' ? i : -1)).filter((i) => i >= 0);
        if (!idx.length) break;
        const i = idx[Math.floor(Math.random() * idx.length)];
        got.push(`${ITEMS[st[i]!.id].name}×${st[i]!.n}`);
        st[i] = null;
      }
      this.events.push({ k: 'banner', t: '物資を奪われた', s: got.length ? `略奪者が共有倉庫から ${got.join('・')} を持ち去った` : '共有倉庫は空だった。略奪者は舌打ちして去った', c: '#e0583e', snd: 'alarm' });
      this.repAdd('r', 5);
      this.moraleAdd(-10 - 5 * this.people.filter((q) => q.trait === 'nervous').length, '物資を奪われた');
      this.endRaid(true);
    }
  }
  /** 商人と売り買い：put＝売る、take＝買う */
  private tradeOp(p: SimPlayer, cmd: string, i: number): void {
    const c = this.contents.get(TRADE_ID);
    if (!c) return;
    if (cmd === 'put') {
      const s = p.bag[i];
      if (!s) return;
      const v = sellPrice(s.id, this.rep.m);
      if (v <= 0) return this.pop(p, `${ITEMS[s.id].name}は買い取ってもらえない`, '#c87a6a', 'error');
      // 軍の機密書類を商人に売ると、軍の残党の信頼を失う
      if (s.id === 'intel') this.repAdd('a', -8 * s.n, `${p.name} が機密書類を商人に売った`);
      this.tradeRep();
      const total = v * s.n;
      p.bag[i] = null;
      p.coin = (p.coin ?? 0) + total;
      addItem(c, s.id, s.n, s.w);
      this.pop(p, `売った：${ITEMS[s.id].name}×${s.n}  +💰${total}`, '#e0c060', 'loot');
    } else if (cmd === 'take') {
      const s = c[i];
      if (!s) return;
      const lot = buyLot(s, this.rep.m);
      if ((p.coin ?? 0) < lot.price) return this.pop(p, `💰 が足りない（${lot.price} 必要・所持 ${p.coin ?? 0}）`, '#c87a6a', 'error');
      const left = addItem(p.bag, s.id, lot.n, s.w);
      if (left === lot.n) return this.pop(p, this.fullMsg(p), '#c87a6a');
      const got = lot.n - left;
      const price = buyPrice(s, this.rep.m) * got;
      this.tradeRep();
      p.coin = (p.coin ?? 0) - price;
      s.n -= got;
      if (s.n <= 0) c[i] = null;
      this.pop(p, `買った：${ITEMS[s.id].name}${got > 1 ? `×${got}` : ''}  -💰${price}`, '#e0c060', 'loot');
    }
  }
  /** 実績と図鑑：この回の記録、この回で取った実績・図鑑（知らせたもの） */
  run: RunStats = emptyRun();
  achGot = new Set<string>();
  codexGot = new Set<string>();
  private achT = 0;
  /** 図鑑に載せる（この回で初めてならイベントで知らせる。保存は各ブラウザ） */
  codex(cat: string, id: string): void {
    const k = `${cat}:${id}`;
    if (this.codexGot.has(k)) return;
    this.codexGot.add(k);
    this.events.push({ k: 'codex', cat, id });
  }
  /** 記録を更新して、達成した実績を知らせる */
  achTick(): void {
    const r = this.run;
    r.day = this.day;
    r.titans = this.titansKilled;
    r.notes = this.notesRead;
    r.run = this.runMode;
    r.mods = this.mods.size;
    r.weekly = !!this.weekly;
    r.solo = this.players.length <= 1;
    for (const p of this.players) {
      if (p.status !== 'alive') continue;
      if (p.bag.some((b) => (b?.w?.q ?? 0) >= 4)) {
        r.legendary = true;
        this.codex('weapon', 'legend');
      }
      for (const w of [p.prim, p.sec]) {
        if (!w) continue;
        this.codex('weapon', w.id);
        if ((w.w?.q ?? 0) >= 4) {
          r.legendary = true;
          this.codex('weapon', 'legend');
        }
      }
      if (p.mel) this.codex('weapon', p.mel.id);
      const d = districtAt(this.world.districts, Math.floor(p.x / TILE), Math.floor(p.y / TILE));
      if (d) {
        if (!r.districts.includes(d.kind)) r.districts.push(d.kind);
        this.codex('district', d.kind);
      }
    }
    for (const a of ACHVS) {
      if (this.achGot.has(a.id) || !a.ok(r)) continue;
      this.achGot.add(a.id);
      this.events.push({ k: 'achv', id: a.id });
    }
  }

  /** 解放した拠点の初期設備を付ける（新しいゲームの開始時。週替わりの挑戦では付けない） */
  applyBaseUnlocks(refs: string[]): void {
    const got: string[] = [];
    const shared = (id: ItemId, n: number) => addItem(this.storage.shared, id, n);
    if (refs.includes('bench2') && this.base.bench < 2) {
      this.base.bench = 2;
      got.push('作業台 Lv2');
    }
    if (refs.includes('garden') && this.base.garden < 1) {
      this.base.garden = 1;
      got.push('菜園');
    }
    if (refs.includes('storage') && this.base.storage < 1) {
      this.base.storage = 1;
      this.resizeStorage();
      got.push('倉庫の拡張');
    }
    if (refs.includes('car')) {
      const v = this.vehicles[0];
      if (v) {
        v.broken = false;
        v.hp = v.maxHp;
        v.fuel = Math.max(v.fuel, 80);
        got.push('動くピックアップ');
      }
    }
    if (refs.includes('gen')) {
      for (const [x, y] of [[BASE_TX + 3, BASE_TY + 3], [BASE_TX - 3, BASE_TY + 3], [BASE_TX + 3, BASE_TY - 3]]) {
        if (this.world.solid(x, y) || this.world.objAt(x, y)) continue;
        const o: SimObj = { id: this.nextObjId++, kind: 'gen', tx: x, ty: y, hp: 250, maxHp: 250, ready: 1, regrowT: 0 };
        this.world.setObj(o);
        this.changed.add(o.id);
        break;
      }
      shared('fuel', 2);
      shared('electronics', 2);
      got.push('発電機と燃料');
    }
    if (refs.includes('spikes')) {
      shared('scrap', 16);
      got.push('罠の材料');
    }
    if (refs.includes('meds')) {
      shared('medkit', 2);
      shared('bandage', 4);
      got.push('救急箱');
    }
    this.storage.ver++;
    if (got.length) this.events.push({ k: 'feed', cat: 'up', t: `解放した初期設備：${got.join('・')}`, c: '#c9e08a' });
  }

  /** 週替わりの挑戦の週（そうでなければ空） */
  weekly = '';
  /** シナリオ（コードで共有した遊び方）：名前と目標 */
  /** 第 2 章：地域と章の番号 */
  region: Region = 'home';
  chapter = 1;
  /** ゲストに送る開始情報（地図の種・地域・変化） */
  startInfo(players: LobbyPlayer[]): StartInfo {
    return { players, seed: this.seed, region: this.region, chapter: this.chapter, ...this.fullWorldDiff() };
  }
  /** 救助されたときに次の章へ持っていく物 */
  private carryOut(): Carry {
    return {
      chapter: this.chapter,
      players: this.players.map((p) => ({ id: p.id, prim: p.prim, sec: p.sec, mel: p.mel, pack: p.pack, coin: p.coin ?? 0, bag: p.bag.filter((x): x is Slot => !!x).slice(0, 8) })),
      people: this.people.slice(0, 2),
      known: [...this.known],
    };
  }
  /** 前の章から持ってきた物を受け取る（武器・リュック・バッグの 8 枠・所持金・設計図・生存者 2 人） */
  carryIn(c: Carry): void {
    for (const cp of c.players) {
      const p = this.players.find((q) => q.id === cp.id);
      if (!p) continue;
      if (cp.prim) p.prim = cp.prim;
      if (cp.sec) p.sec = cp.sec;
      if (cp.mel) p.mel = cp.mel;
      if (cp.pack) p.pack = cp.pack as ItemId;
      p.coin = cp.coin;
      p.bag = emptyBag(p.bag.length);
      for (const sl of cp.bag) addItem(p.bag, sl.id, sl.n, sl.w);
    }
    for (const k of c.known) this.known.add(k);
    for (const pp of c.people) {
      this.survivors.push(pp.role);
      this.people.push(pp as Person);
    }
    this.events.push({ k: 'banner', t: `第 ${this.chapter} 章：${REGION_NAME[this.region]}`, s: `${REGION_DESC[this.region]}。持ってきた物と仲間で、また生き延びろ`, c: '#f0d070', snd: 'day' });
  }
  /** シナリオの名前（結果に残す） */
  scenName = '';
  scen: { name: string; goal: 'rescue' | 'cure' | 'days' | 'kills'; n?: number } | null = null;
  private scenT = 0;
  /** シナリオの目標（日数・撃破数）を満たしたら勝ち */
  private checkScenario(dt: number): void {
    const sc = this.scen;
    if (!sc || (this.scenT -= dt) > 0) return;
    this.scenT = 1;
    const kills = this.players.reduce((a, q) => a + q.kills, 0);
    const done = sc.goal === 'days' ? this.day > (sc.n ?? 10) || (this.day === (sc.n ?? 10) && this.phase === 'night' && this.minute() >= 22 * 60) : sc.goal === 'kills' ? kills >= (sc.n ?? 200) : false;
    if (!done) return;
    this.events.push({ k: 'banner', t: 'シナリオの目標を達成', s: `「${sc.name}」— ${sc.goal === 'days' ? `${sc.n} 日を生き延びた` : `感染体を ${sc.n} 体倒した`}`, c: '#f0d070', snd: 'clear' });
    this.scen = null;
    this.goalT = 5;
  }
  private goalT = 0;

  /** ルールの変化（新しいゲームの開始時に選ぶ） */
  mods = new Set<ModId>();
  setMods(ids: string[]): void {
    this.mods = new Set(cleanMods(ids));
    if (this.mods.has('glass')) for (const p of this.players) p.hp = p.maxHp = 70;
    if (this.mods.size)
      this.events.push({ k: 'feed', cat: 'info', t: `ルールの変化：${MODS.filter((d) => this.mods.has(d.id)).map((d) => d.name).join('・')}（点数 ×${modMult([...this.mods])}）`, c: '#e0a33a' });
  }
  private hordeDay(day: number): boolean {
    return this.mods.has('horde') ? day % 2 === 0 : isHordeDay(day);
  }
  private winterStart(): number {
    return this.mods.has('earlywinter') ? 11 : WINTER_DAY;
  }

  /** 新しいゲームの遊び方を決める（ソロ・ホスト・ローカル協力の開始時） */
  setRunMode(m: RunMode): void {
    this.runMode = m;
    if (m === 'd30' && !this.rescue.day) this.rescue.day = RESCUE_DAY;
    this.events.push({
      k: 'feed',
      cat: 'info',
      t: m === 'd30' ? `30日モード：DAY ${RESCUE_DAY} の朝に救助が来る。前の晩が最後の防衛。無線を直せば早く呼べる` : '期限なしモード：救助は来ない。無線の部品を3つ集めて直せば、自分で救助を呼べる',
      c: '#f0d070',
    });
  }

  private rescueSnap(): RescueSnap {
    return { mode: this.runMode, stage: this.rescue.stage, parts: this.rescue.parts, threat: this.threat(), ...(this.rescue.day ? { day: this.rescue.day } : {}) };
  }

  /** 部品の置き場所：近い・中くらい・遠いの 3 か所（危険度 2・3・4 の施設） */
  private newRescueSites(only?: number): void {
    const used = new Set<number>();
    const locOf = (st: SiteSnap) => this.world.locations.findIndex((l) => st.tx >= l.x && st.ty >= l.y && st.tx < l.x + l.w && st.ty < l.y + l.h);
    for (const st of [...this.sites, ...this.rsites]) used.add(locOf(st));
    for (const j of this.jobs) used.add(j.loc);
    const names = ['通信塔', '無線基地', '発電所跡'];
    for (let k = 0; k < 3; k++) {
      if (only !== undefined && k !== only) continue;
      const want = 2 + k;
      const cands = this.world.locations
        .map((l, i) => ({ l, i }))
        .filter(({ l, i }) => l.kind !== 'base' && l.kind !== 'ruin' && !used.has(i))
        .sort((a, b) => Math.abs(a.l.tier - want) - Math.abs(b.l.tier - want) + (Math.random() - 0.5) * 0.9);
      for (const { l, i } of cands) {
        const spot = this.crateSpot(i);
        if (!spot) continue;
        used.add(i);
        const o: SimObj = { id: this.nextObjId++, kind: 'mcrate', tx: spot[0], ty: spot[1], hp: 1, maxHp: 1, ready: 1, regrowT: 0 };
        this.world.setObj(o);
        this.changed.add(o.id);
        const c = emptyBag(8);
        addItem(c, (['rpart1', 'rpart2', 'rpart3'] as ItemId[])[k], 1);
        addItem(c, 'ammo762', 10 + k * 10);
        if (k >= 1) addItem(c, 'medkit', 1);
        if (k >= 2) addItem(c, 'upkit', 1);
        this.contents.set(o.id, c);
        const st: SiteSnap & { guards: boolean; levers?: number[] } = { id: this.siteSeq++, kind: 'tower' as const, name: `${l.name}の${names[k]}`, tx: spot[0], ty: spot[1], crate: o.id, guards: false };
        // 無線基地：箱はシャッターの中。離れた 2 つのレバーを同時に（3 秒以内に）引くと開く。ひとりなら工具で鍵を壊す
        if (k === 1) {
          const lv: number[] = [];
          // 施設の空いたマスから、いちばん離れた 2 つ（ひとりでは同時に引けない距離）
          const free: [number, number][] = [];
          for (let y = l.y + 1; y < l.y + l.h - 1; y++)
            for (let x = l.x + 1; x < l.x + l.w - 1; x++) if (!this.world.solid(x, y) && !this.world.objAt(x, y) && Math.hypot(x - spot[0], y - spot[1]) >= 2) free.push([x, y]);
          let pair: [number, number][] | null = null;
          let bestD = 4;
          for (let i = 0; i < free.length; i += 2)
            for (let j = i + 1; j < free.length; j += 3) {
              const d = Math.hypot(free[i][0] - free[j][0], free[i][1] - free[j][1]);
              if (d > bestD) {
                bestD = d;
                pair = [free[i], free[j]];
              }
            }
          for (const [x, y] of pair ?? []) {
            const lo: SimObj = { id: this.nextObjId++, kind: 'lever', tx: x, ty: y, hp: 1, maxHp: 1, ready: 0, regrowT: 0 };
            this.world.setObj(lo);
            this.changed.add(lo.id);
            lv.push(lo.id);
          }
          if (lv.length === 2) {
            st.levers = lv;
            this.locks.set(o.id, { levers: lv, pulled: new Map() });
          }
        }
        this.rsites = [...this.rsites, st];
        break;
      }
    }
  }

  /** その部品がどこかに残っているか（持ち物・倉庫・箱・落とした袋・トランク） */
  private partExists(id: ItemId): boolean {
    for (const p of this.players) if (countItem(p.bag, id) > 0) return true;
    if (countItem(this.storage.shared, id) > 0) return true;
    for (const b of Object.values(this.storage.personal)) if (countItem(b, id) > 0) return true;
    for (const c of this.contents.values()) if (countItem(c, id) > 0) return true;
    return false;
  }

  /** 毎朝：失くした部品があれば、新しい場所に置き直す（進行不能にしない） */
  private checkRescueParts(): void {
    if (this.rescue.stage > 0) return;
    (['rpart1', 'rpart2', 'rpart3'] as ItemId[]).forEach((id, k) => {
      if (this.rescue.parts & (1 << k)) return;
      if (this.partExists(id)) return;
      // 古い置き場所（箱の中身が入れ替わった・制圧済み）は地図から消す
      this.rsites = this.rsites.filter((x) => !x.name.endsWith(['通信塔', '無線基地', '発電所跡'][k]));
      this.newRescueSites(k);
      this.events.push({ k: 'feed', cat: 'info', t: `無線：失くした「${ITEMS[id].name}」の代わりが見つかった（地図に◆）`, c: '#f0d070' });
    });
  }

  /** 拠点の無線：部品の取り付け → 修理 → 救助を呼ぶ */
  private rescueRadio(p: SimPlayer): boolean {
    const r = this.rescue;
    if (r.stage === 0) {
      const got: string[] = [];
      (['rpart1', 'rpart2', 'rpart3'] as ItemId[]).forEach((id, k) => {
        if (r.parts & (1 << k)) return;
        if (countItem(p.bag, id) + countItem(this.storage.shared, id) < 1) return;
        this.payCost(p, { [id]: 1 });
        r.parts |= 1 << k;
        got.push(ITEMS[id].name);
      });
      if (!got.length) return false;
      const n = [1, 2, 4].filter((b) => r.parts & b).length;
      if (n >= 3) r.stage = 1;
      this.events.push({ k: 'feed', cat: 'up', t: `${p.name} が救助無線に ${got.join('・')} を取り付けた（${n}/3）${n >= 3 ? ' — 部品がそろった！ 修理には 工具セット1・電子部品2' : ''}`, c: '#f0d070', snd: 'clear' });
      return true;
    }
    if (r.stage === 1) {
      const need: Partial<Record<ItemId, number>> = { tools: 1, electronics: 2 };
      const short = (Object.entries(need) as [ItemId, number][]).find(([m, n]) => countItem(p.bag, m) + countItem(this.storage.shared, m) < n);
      if (short) {
        this.pop(p, `救助無線の修理に必要：工具セット1・電子部品2（足りない：${ITEMS[short[0]].name}）`, '#f0d070', 'error');
        return true;
      }
      this.payCost(p, need);
      r.stage = 2;
      // 無線が直った晩は、電波に引かれて巨像が来る
      this.bossNightDay = this.phase === 'night' ? this.day + 1 : this.day;
      this.events.push({ k: 'feed', cat: 'up', t: `${p.name} が救助無線を直した！ もう一度 無線で [F] — 救助を呼べる`, c: '#f0d070', snd: 'clear' });
      return true;
    }
    if (r.stage === 2) {
      // 呼ぶと次の朝に救助（夜に呼んだら翌々日の朝）。その前の晩が最後の防衛
      const rd = this.phase === 'night' ? this.day + 2 : this.day + 1;
      const last = this.callConfirm.get(p.id) ?? -99;
      if (this.time - last > 4) {
        this.callConfirm.set(p.id, this.time);
        this.pop(p, `もう一度 [F] で救助を呼ぶ — DAY ${rd} の朝に救助。前の晩は最後の防衛（大群）`, '#f0d070');
        return true;
      }
      r.stage = 3;
      r.day = r.day ? Math.min(r.day, rd) : rd;
      this.announceThreat();
      this.events.push({ k: 'banner', t: '救助を呼んだ', s: `救助ヘリは DAY ${r.day} の朝に来る。それまで生き延びろ — 前の晩は最後の防衛`, c: '#f0d070', snd: 'alarm' });
      return true;
    }
    this.pop(p, `救助は DAY ${r.day} の朝に来る`, '#f0d070');
    return true;
  }

  // ======================== 無線の依頼 ========================

  /** その日の依頼を作り直す（物資箱を施設に置く） */
  private newJobs(announce: boolean): void {
    const lv = radioLevel(this.radioDone);
    for (const j of this.jobs) if (!j.done) this.dropStale(j.crate);
    const jobs = makeJobs(this.world.locations, this.day, lv, Math.random, this.jobSeq);
    this.jobSeq += jobs.length;
    for (const j of jobs) {
      if (j.kind === 'scout') continue;
      const spot = this.crateSpot(j.loc);
      if (!spot) {
        j.kind = 'scout';
        j.title = j.title.replace(/から回収|の救援物資/, 'の偵察');
        j.desc = `${this.world.locations[j.loc].name}の様子を見てきてほしい（施設に入れば達成）`;
        delete j.item;
        delete j.need;
        continue;
      }
      const o: SimObj = { id: this.nextObjId++, kind: 'mcrate', tx: spot[0], ty: spot[1], hp: 1, maxHp: 1, ready: 1, regrowT: 0 };
      this.world.setObj(o);
      this.changed.add(o.id);
      const c = emptyBag(8);
      if (j.kind === 'fetch' && j.item && j.need) addItem(c, j.item, j.need);
      else for (const r of jobReward(j.tier, rewardMul(lv) * 1.3)) addItem(c, r.id, r.n);
      if (Math.random() < 0.5) addItem(c, 'can', 1);
      this.contents.set(o.id, c);
      j.crate = o.id;
    }
    this.jobs = jobs;
    if (announce) this.events.push({ k: 'feed', cat: 'info', t: `無線：今日の依頼が ${jobs.length} 件届いた — 画面右の一覧と、コンパス・地図 [B] の印を見よう`, c: '#8ac0e0', snd: 'alarm' });
  }

  /** 施設の中の、物資箱を置ける床 */
  private crateSpot(locIdx: number): [number, number] | null {
    const l = this.world.locations[locIdx];
    if (!l) return null;
    const cand: [number, number][] = [];
    for (let y = l.y + 1; y < l.y + l.h - 1; y++)
      for (let x = l.x + 1; x < l.x + l.w - 1; x++) {
        if (this.world.solid(x, y) || this.world.objAt(x, y)) continue;
        // 通路を塞がないよう、壁ぎわ（隣に固いマスがある所）を優先
        const wall = this.world.solid(x + 1, y) || this.world.solid(x - 1, y) || this.world.solid(x, y + 1) || this.world.solid(x, y - 1);
        if (wall) cand.push([x, y]);
      }
    return cand.length ? cand[Math.floor(Math.random() * cand.length)] : null;
  }

  private updateJobs(dt: number): void {
    this.jobCheckT -= dt;
    if (this.jobCheckT > 0) return;
    this.jobCheckT = 0.5;
    for (const j of this.jobs) {
      if (j.done) continue;
      if (j.kind === 'scout') {
        const l = this.world.locations[j.loc];
        const p = this.players.find((q) => q.status === 'alive' && !q.away && q.x / TILE >= l.x && q.y / TILE >= l.y && q.x / TILE < l.x + l.w && q.y / TILE < l.y + l.h);
        if (p) this.completeJob(j, p);
      } else if (j.kind === 'fetch' && j.item) {
        let have = countItem(this.storage.shared, j.item);
        for (const p of this.players) if (p.status !== 'dead') have += countItem(p.bag, j.item);
        j.have = Math.min(j.need ?? 1, have);
      }
    }
  }

  /** 無線で報告：回収の依頼の品を（バックパック → 共有倉庫の順に）渡す */
  private useRadio(p: SimPlayer): void {
    if (this.sendCure(p)) return;
    if (this.payTribute(p)) return;
    // 軍の機密書類を無線で軍の残党に渡す（信頼が上がる）
    const intel = countItem(p.bag, 'intel');
    if (intel > 0) {
      this.payCost(p, { intel });
      this.repAdd('a', 15 * intel, `${p.name} が機密書類 ${intel} 枚を軍の残党に渡した`);
      return;
    }
    let reported = 0;
    for (const j of this.jobs) {
      if (j.done || j.kind !== 'fetch' || !j.item || !j.need) continue;
      if (countItem(p.bag, j.item) + countItem(this.storage.shared, j.item) < j.need) continue;
      this.payCost(p, { [j.item]: j.need });
      this.completeJob(j, p);
      reported++;
    }
    if (reported) return;
    if (this.rescueRadio(p)) return;
    const open = this.jobs.filter((j) => !j.done);
    if (!open.length) return this.pop(p, '無線：今日の依頼はすべて達成した。明日の朝に新しい依頼が届く', '#8ac0e0');
    const f = open.find((j) => j.kind === 'fetch');
    this.pop(p, f && f.item ? `無線：「${ITEMS[f.item].name} ×${f.need} を待っている」` : '無線：報告する品はまだない', '#8ac0e0', 'error');
  }

  private completeJob(j: Job, by: SimPlayer): void {
    j.done = true;
    if (j.ask !== undefined) {
      const pp = this.people[j.ask];
      this.moraleAdd(pp && j.item === pp.like ? 20 : 15, `${pp?.name ?? '生存者'}の頼みを聞いた`);
      addItem(this.storage.shared, Math.random() < 0.5 ? 'valuables' : 'upkit', 1);
      this.storage.ver++;
      for (const p of this.players) if (p.status === 'alive') this.gainXp(p, 3, 15);
      this.events.push({ k: 'job', t: `頼みごと達成：${j.title}（${by.name}） — お礼は共有倉庫へ` });
      return;
    }
    this.repAdd('a', 5);
    this.tutMark(by, TUT_JOB);
    const lvBefore = radioLevel(this.radioDone);
    this.radioDone++;
    const lv = radioLevel(this.radioDone);
    // 報酬：救援物資は箱の中身。それ以外は共有倉庫（入りきらなければ収納箱）へ
    let where = '物資箱の中身が報酬';
    if (j.kind !== 'cache') {
      const box = [...this.world.objects.values()].find((o) => o.kind === 'box');
      for (const r of jobReward(j.tier, rewardMul(lvBefore))) {
        let left = addItem(this.storage.shared, r.id, r.n);
        if (left > 0 && box) {
          if (!this.contents.has(box.id)) this.contents.set(box.id, emptyBag(12));
          left = addItem(this.contents.get(box.id)!, r.id, left);
          box.ready = 1;
          this.changed.add(box.id);
        }
      }
      this.storage.ver++;
      where = '報酬は拠点の共有倉庫へ';
    }
    // 協力：生きている全員に経験値
    for (const p of this.players) if (p.status === 'alive') this.gainXp(p, 0, 8 + j.tier * 8);
    this.events.push({ k: 'job', t: `依頼達成：${j.title}（${by.name}） — ${where}`, lvUp: lv > lvBefore ? lv : undefined });
    this.events.push({ k: 'feed', cat: 'up', t: `★${j.tier} 依頼達成：${j.title} — ${where}`, c: '#e0cfa8', snd: 'clear' });
    if (lv > lvBefore) this.events.push({ k: 'feed', cat: 'up', t: `無線の信頼度が Lv${lv} に上がった！ 依頼の報酬 +${Math.round((rewardMul(lv) - 1) * 100)}%${lv === 3 ? '・遠い依頼がもう1件届くように' : ''}`, c: '#e0b25a', snd: 'level' });
  }

  // ======================== 拠点づくり ========================

  /** 素材をバックパック → 共有倉庫の順に払う */
  private payCost(p: SimPlayer, cost: Partial<Record<ItemId, number>>): void {
    for (const [m, need] of Object.entries(cost) as [ItemId, number][]) {
      const got = removeItem(p.bag, m, need);
      if (got < need) removeItem(this.storage.shared, m, need - got);
    }
    this.storage.ver++;
  }

  private build(p: SimPlayer, kind: string, tx: number, ty: number): void {
    if (p.status !== 'alive') return;
    const def = buildDef(kind);
    if (!def) return;
    if ((def.lv ?? 1) > this.base.bench) return this.pop(p, `作業台 Lv${def.lv} が必要`, '#c87a6a', 'error');
    const occ = [...this.players.filter((q) => q.status !== 'dead' && !q.away), ...this.zombies.filter((z) => !z.dead)];
    const err = buildSpotError(this.world, def.kind, tx, ty, p.x, p.y, occ);
    if (err) return this.pop(p, err, '#c87a6a', 'error');
    // 技術者：素材 4 割減・耐久 1.3 倍
    const eng = p.job === 'engineer';
    const cost = eng ? (Object.fromEntries(Object.entries(def.cost).map(([k, n]) => [k, Math.max(1, Math.ceil((n as number) * 0.6))])) as typeof def.cost) : def.cost;
    const short = canAfford({ ...def, cost }, p.bag, this.storage.shared);
    if (short) return this.pop(p, `素材が足りない（${ITEMS[short].name}）`, '#c87a6a', 'error');
    this.payCost(p, cost);
    const bhp = Math.round(def.hp * (eng ? 1.3 : 1));
    const o: SimObj = { id: this.nextObjId++, kind: def.kind, tx, ty, hp: bhp, maxHp: bhp, ready: 0, regrowT: 0 };
    this.world.setObj(o);
    this.changed.add(o.id);
    this.flowTimer = Math.min(this.flowTimer, 0.1);
    this.events.push({ k: 'built', x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE, kind: def.kind, id: p.id });
    this.run.built++;
    this.dayLog.built++;
    this.tutMark(p, TUT_BUILD);
    this.gainXp(p, 2, 2);
    this.makeNoise((tx + 0.5) * TILE, (ty + 0.5) * TILE, 120, false);
  }

  /** 建てた物を撤去：素材の半分が戻る */
  private unbuild(p: SimPlayer, id: number): void {
    const o = this.world.objects.get(id);
    if (!o || !BUILD_KINDS.has(o.kind) || p.status !== 'alive') return;
    if (Math.hypot((o.tx + 0.5) * TILE - p.x, (o.ty + 0.5) * TILE - p.y) > BUILD_RANGE_PX) return this.pop(p, '遠すぎる', '#c87a6a', 'error');
    const def = buildDef(o.kind)!;
    if (o.kind === 'sbox' && (this.contents.get(o.id) ?? []).some((x) => x)) return this.pop(p, '中身を空にしてから撤去しよう', '#c87a6a', 'error');
    for (const [m, n] of Object.entries(def.cost) as [ItemId, number][]) {
      const back = Math.floor((n * o.hp) / o.maxHp / 2);
      if (back > 0) {
        const left = addItem(p.bag, m, back);
        if (left > 0) {
          const bag = this.groundBag(p.x, p.y);
          if (bag) addItem(this.contents.get(bag.id)!, m, left);
        }
      }
    }
    if (o.kind === 'raintank' && o.ready > 0) addItem(p.bag, 'water', o.ready);
    this.world.removeObj(o.id);
    this.changed.delete(o.id);
    this.removed.push(o.id);
    this.flowTimer = Math.min(this.flowTimer, 0.1);
    this.pop(p, `${def.name}を撤去（素材が半分戻った）`, '#d8c48a', 'craft');
  }

  /** [F]：雨水タンクの水を回収／傷んだ物を修理 */
  private useBuilt(p: SimPlayer, o: SimObj): void {
    const def = buildDef(o.kind)!;
    if (o.kind === 'gen' && o.hp >= o.maxHp * 0.6) {
      if (o.ready >= 3) return this.pop(p, '発電機の燃料は満タン（3 晩分）', '#cccccc');
      if (countItem(p.bag, 'fuel') + countItem(this.storage.shared, 'fuel') < 1) return this.pop(p, `発電機：燃料が要る（残り ${o.ready} 晩分）`, '#e0c060', 'error');
      this.payCost(p, { fuel: 1 });
      o.ready++;
      this.changed.add(o.id);
      if (this.phase === 'night' && !o.regrowT) this.powerUp();
      return this.pop(p, `発電機に給油した（${o.ready} 晩分）`, '#e0c060', 'craft');
    }
    if (o.kind === 'raintank' && o.ready > 0) {
      const left = addItem(p.bag, 'water', o.ready);
      const got = o.ready - left;
      if (got <= 0) return this.pop(p, 'バックパックがいっぱい', '#c87a6a', 'error');
      o.ready = left;
      this.changed.add(o.id);
      this.pop(p, `きれいな水 ×${got} を回収`, '#8ac0e0', 'loot');
      return;
    }
    if (o.hp >= o.maxHp) return;
    if (countItem(p.bag, 'scrap') + countItem(this.storage.shared, 'scrap') < 1) return this.pop(p, '修理には鉄くずが1つ必要', '#c87a6a', 'error');
    this.payCost(p, { scrap: 1 });
    o.hp = Math.min(o.maxHp, o.hp + o.maxHp * 0.4);
    this.changed.add(o.id);
    this.events.push({ k: 'built', x: (o.tx + 0.5) * TILE, y: (o.ty + 0.5) * TILE, kind: o.kind, id: p.id, repair: true });
    this.pop(p, `${def.name}を修理（${Math.round((o.hp / o.maxHp) * 100)}%）`, '#d8c48a', 'craft');
  }

  /** 雨水タンクに水が貯まる */
  private updateBuilds(dt: number): void {
    const rate = this.weather === 'storm' ? 1 / 25 : this.weather === 'rain' ? 1 / 45 : 0;
    if (!rate) return;
    for (const o of this.world.objects.values()) {
      if (o.kind !== 'raintank' || o.ready >= RAINTANK_MAX) continue;
      o.regrowT += rate * dt;
      if (o.regrowT >= 1) {
        o.regrowT -= 1;
        o.ready++;
        this.changed.add(o.id);
      }
    }
  }

  private craft(p: SimPlayer, id: string): void {
    const r = RECIPES.find((x) => x.id === id);
    if (!r) return;
    if (r.bp && !this.known.has(r.id)) return this.pop(p, 'まだ設計図を覚えていない', '#c87a6a', 'error');
    if (r.id === 'meleefix') {
      const ms = p.mel ? MELEE_STATS[p.mel.id as MeleeId] : null;
      if (!ms) return this.pop(p, '修理する近接武器を装備していない', '#c87a6a');
      if ((p.mel!.w?.mag ?? ms.dur) >= ms.dur) return this.pop(p, `${ms.name}は傷んでいない`, '#cccccc');
      if (!this.nearKind(p, BENCH_KINDS, BENCH_RANGE)) return this.pop(p, '作業台の近くでないと修理できない', '#c87a6a');
      const short = (Object.entries(r.cost) as [ItemId, number][]).find(([m, k]) => countItem(p.bag, m) + countItem(this.storage.shared, m) < k);
      if (short) return this.pop(p, '素材が足りない', '#c87a6a');
      this.payCost(p, r.cost);
      p.mel!.w = { mag: ms.dur };
      this.pop(p, `${ms.name}を修理した`, '#c9a85a', 'craft');
      this.tutMark(p, TUT_CRAFT);
      return;
    }
    if (r.station === 'stove' && !this.nearKind(p, STOVE_KINDS, BENCH_RANGE)) {
      this.pop(p, '調理かまどの近くで作る（拠点に建てられる）', '#c87a6a');
      return;
    }
    if (r.bench && !this.nearKind(p, BENCH_KINDS, BENCH_RANGE)) {
      this.pop(p, '作業台の近くでないと作れない', '#c87a6a');
      return;
    }
    if ((r.lv ?? 1) > this.base.bench) {
      this.pop(p, `作業台 Lv${r.lv} が必要`, '#c87a6a');
      return;
    }
    const cost = Object.entries(r.cost) as [ItemId, number][];
    for (const [m, need] of cost) {
      if (countItem(p.bag, m) < need) {
        this.pop(p, '素材が足りない', '#c87a6a');
        return;
      }
    }
    for (const [m, need] of cost) removeItem(p.bag, m, need);
    const left = addItem(p.bag, r.out.id, r.out.n);
    if (left > 0) {
      // 入りきらない分は足元へ
      const bag = this.groundBag(p.x, p.y);
      if (bag) addItem(this.contents.get(bag.id)!, r.out.id, left);
    }
    this.dayLog.crafted++;
    this.pop(p, `${r.name} を作成`, '#c9a85a', 'craft');
    this.tutMark(p, TUT_CRAFT);
    this.gainXp(p, 2, 1);
  }

  private ping(p: SimPlayer, tx: number, ty: number): void {
    if ((this.pingCd.get(p.id) ?? -9) > this.time - 0.8) return;
    this.pingCd.set(p.id, this.time);
    const x = (tx + 0.5) * TILE;
    const y = (ty + 0.5) * TILE;
    let t: 'enemy' | 'loot' | 'go' = 'go';
    if (this.zombies.some((z) => Math.hypot(z.x - x, z.y - y) < 90)) t = 'enemy';
    else {
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const o = this.world.objAt(tx + dx, ty + dy);
          if (o && CONTAINER_KINDS.has(o.kind)) t = 'loot';
        }
    }
    this.events.push({ k: 'ping', id: p.id, x, y, t });
  }

  private nearKind(p: { x: number; y: number; layer?: number }, kinds: ReadonlySet<ObjKind>, range: number): SimObj | null {
    if (p.layer) return null;
    const ptx = Math.floor(p.x / TILE);
    const pty = Math.floor(p.y / TILE);
    const r = Math.ceil(range / TILE) + 1;
    for (let ty = pty - r; ty <= pty + r; ty++)
      for (let tx = ptx - r; tx <= ptx + r; tx++) {
        const o = this.world.objAt(tx, ty);
        if (o && kinds.has(o.kind) && Math.hypot((o.tx + 0.5) * TILE - p.x, (o.ty + 0.5) * TILE - p.y) <= range) return o;
      }
    return null;
  }

  // ======================== ドア・探索 ========================

  private toggleDoor(p: SimPlayer, d: SimObj): void {
    if (d.ready === 1) {
      const blocked =
        this.players.some((pl) => pl.status !== 'dead' && circleOverlapsTile(pl.x, pl.y, PLAYER.radius - 2, d.tx, d.ty)) ||
        this.zombies.some((z) => circleOverlapsTile(z.x, z.y, ZOMBIE[z.type].radius - 2, d.tx, d.ty));
      if (blocked) {
        this.pop(p, 'ふさがっていて閉められない', '#aaaaaa');
        return;
      }
    }
    d.ready = d.ready ? 0 : 1;
    this.changed.add(d.id);
    const x = (d.tx + 0.5) * TILE;
    const y = (d.ty + 0.5) * TILE;
    this.events.push({ k: 'door', x, y, open: d.ready === 1 });
    this.makeNoise(x, y, 230, false);
    this.flowTimer = Math.min(this.flowTimer, 0.1);
  }

  /** F キー：いちばん近いドア／入れ物／倉庫を操作。何もなければ回復/食事 */
  private interact(p: SimPlayer): void {
    if (!p.viewing && !p.storage && !p.search && this.useHatch(p)) return;
    if (p.layer) {
      if (p.viewing) {
        p.viewing = 0;
        return;
      }
      if (p.search) {
        p.search = null;
        return;
      }
    } else if (this.talkNpc(p)) return;
    // 窓の正面なら、窓を越える（仲間がいれば肩車）
    if (!p.veh && this.tryWindow(p)) return;
    if (p.viewing || p.storage) {
      p.viewing = 0;
      p.storage = 0;
      return;
    }
    if (!p.veh && !p.layer && this.trader && Math.hypot(this.trader.x - p.x, this.trader.y - p.y) < 70) {
      p.viewing = TRADE_ID;
      return;
    }
    if (p.veh) {
      this.exitVehicle(p);
      return;
    }
    const nv = p.layer ? null : this.nearVehicle(p);
    if (nv) {
      this.useVehicle(p, nv);
      return;
    }
    if (p.search) {
      p.search = null;
      return;
    }
    let best: SimObj | null = null;
    let bd = 64;
    const ptx = Math.floor(p.x / TILE);
    const pty = Math.floor(p.y / TILE);
    for (let ty = pty - 2; ty <= pty + 2; ty++)
      for (let tx = ptx - 2; tx <= ptx + 2; tx++) {
        const o = this.worldOf(p).objAt(tx, ty);
        if (!o) continue;
        const usable =
          o.kind === 'door' ||
          STORAGE_KINDS.has(o.kind) ||
          (CONTAINER_KINDS.has(o.kind) && (o.kind !== 'car' || o.hp > 0)) ||
          o.kind === 'bed' ||
          o.kind === 'cot' ||
          o.kind === 'sbox' ||
          o.kind === 'radio' ||
          o.kind === 'lever' ||
          o.kind === 'gen' ||
          (BUILD_KINDS.has(o.kind) && (o.hp < o.maxHp || (o.kind === 'raintank' && o.ready > 0)));
        if (!usable) continue;
        const d = Math.hypot((o.tx + 0.5) * TILE - p.x, (o.ty + 0.5) * TILE - p.y) - (o.kind === 'door' ? 0 : 6);
        if (d < bd) {
          bd = d;
          best = o;
        }
      }
    if (best && (best.kind === 'bed' || best.kind === 'cot')) {
      this.trySleep(p, best);
      return;
    }
    if (best && best.kind === 'sbox') {
      // 保管箱：探索なしですぐ開く。中身はずっと残る
      if (!this.contents.has(best.id)) this.contents.set(best.id, emptyBag(16));
      p.viewing = best.id;
      return;
    }
    if (best && best.kind === 'radio') {
      this.useRadio(p);
      return;
    }
    if (best && best.kind === 'lever') return this.pullLever(p, best);
    if (best && this.locks.has(best.id)) return this.cutLock(p, best);
    if (best && BUILD_KINDS.has(best.kind)) {
      this.useBuilt(p, best);
      return;
    }
    if (!best) {
      if (p.hp < p.maxHp - 25 && this.useMeds(p, false)) return;
      if (p.hunger < 70) this.useFood(p, false);
      return;
    }
    if (best.kind === 'door') return this.toggleDoor(p, best);
    if (STORAGE_KINDS.has(best.kind)) {
      p.storage = 1;
      return;
    }
    // 探索開始：未探索なら時間がかかる（危険な場所・武器ケースほど長い）
    const tier = this.tierAt(best.tx, best.ty);
    const fresh = best.ready === 1 && best.kind !== 'bag';
    const base = fresh ? 1.5 + tier * 0.15 + (best.kind === 'wcase' || best.kind === 'mcrate' || best.kind === 'drop' ? 0.5 : 0) : 0.3;
    let dur = base * skillMods(p.xp).searchMul;
    let loud = false;
    // 金庫：バールを構えていれば速いがうるさい。工具セットなら遅いが静か。どちらもなければ開かない
    if (best.kind === 'safe' && fresh) {
      const bar = p.mel?.id === 'crowbar' && p.tool === Tool.Melee;
      const pick = hasPerk(p.xp, 'pick');
      if (!bar && countItem(p.bag, 'tools') < 1 && !pick) {
        if (p.mel?.id === 'crowbar') return this.pop(p, '金庫：バールを構えて（近接に持ち替えて）[F]', '#e0c060', 'error');
        return this.pop(p, '金庫：バールでこじ開けるか、工具セットで開ける', '#e0c060', 'error');
      }
      loud = bar;
      dur = bar ? 3 : pick ? (countItem(p.bag, 'tools') > 0 ? 4 : 10) : 8;
      if (bar && p.mel?.w) p.mel.w.mag = Math.max(1, p.mel.w.mag - 12);
      this.pop(p, bar ? 'バールで金庫をこじ開けている — 大きな音が響く！' : '工具セットで金庫を静かに開けている（8 秒）', '#e0c060');
    }
    p.search = { cid: best.id, t: 0, dur, x: p.x, y: p.y, loud };
    if (fresh) this.events.push({ k: 'search', id: p.id, x: (best.tx + 0.5) * TILE, y: (best.ty + 0.5) * TILE, done: false });
  }

  private openContainer(p: SimPlayer, o: SimObj): void {
    if (this.locks.has(o.id)) {
      // 鍵を焼き切った
      this.locks.delete(o.id);
      this.events.push({ k: 'feed', cat: 'up', t: `${p.name} がシャッターの鍵を壊した`, c: '#e0c060' });
    }
    if (!this.contents.has(o.id)) {
      const c = this.rollLoot(o);
      // 地下の箱：誰にも漁られていないので良い物が出やすい
      if (isUpperId(o.id)) this.rareDrop(c, this.tierAt(o.tx, o.ty) + 1, 2);
      if (isUnderId(o.id)) {
        this.rareDrop(c, 4, 3);
        if (Math.random() < 0.5) {
          const id = (['ammo762ap', 'ammo9ap', 'upkit', 'tools', 'abx', 'valuables'] as ItemId[])[Math.floor(Math.random() * 6)];
          addItem(c, id, id.startsWith('ammo') ? 15 : 1);
        }
      }
      // 目利き：もう一度レアの抽選
      if (hasPerk(p.xp, 'eye') && o.kind !== 'box' && o.kind !== 'bag') this.rareDrop(c, this.tierAt(o.tx, o.ty), 2);
      this.contents.set(o.id, c);
    }
    const cj = this.jobs.find((j) => j.crate === o.id && j.kind === 'cache' && !j.done);
    if (cj) this.completeJob(cj, p);
    this.bcFound(p, o.id);
    if (o.ready && o.kind !== 'bag') this.dayLog.searched++;
    if (o.ready && o.kind !== 'bag') this.gainXp(p, 0, 4 + this.tierAt(o.tx, o.ty) * 3 + (o.kind === 'drop' ? 15 : 0));
    if (o.id === this.dropObj && o.ready) {
      this.dropObj = null;
      this.events.push({ k: 'feed', cat: 'loot', t: `${p.name} が補給物資を開けた`, c: '#e0b070' });
    }
    if (o.ready && o.kind !== 'bag') {
      o.ready = 0;
      // 探索済みの入れ物は 2〜3日ほどで中身が戻る（長い1日でも同じ所を回るだけにならない）
      o.regrowT = o.kind === 'safe' ? 1e12 : CYCLE_SECONDS * (2 + Math.random());
      if (o.kind === 'safe') this.run.safes++;
      this.changed.add(o.id);
      this.events.push({ k: 'search', id: p.id, x: (o.tx + 0.5) * TILE, y: (o.ty + 0.5) * TILE, done: true });
      this.tutMark(p, TUT_SEARCH);
    }
    p.viewing = o.id;
  }

  private tierAt(tx: number, ty: number): number {
    const loc = locationAt(this.world.locations, tx, ty);
    if (loc) return loc.kind === 'base' ? 0 : loc.tier;
    return tierAtDistance(Math.hypot(tx - BASE_TX, ty - BASE_TY));
  }

  /** 入れ物の中身を生成（遠く危険な場所ほど多く・レアに） */
  /** 品質を決める：遠く・危険な所ほど良い物が出やすい */
  private rollQ(tier: number, bonus = 0): number {
    const r = Math.random();
    const t = Math.min(4, tier + bonus);
    // 最も危険な地区（と補給物資）だけ、ごくまれに伝説
    if (t >= 4 && r < 0.008) return 4;
    if (r < 0.01 + t * 0.012) return 4 <= t + 1 ? 3 : 2;
    if (r < 0.05 + t * 0.04) return 2;
    if (r < 0.25 + t * 0.06) return 1;
    return 0;
  }

  /** レアドロップ：まれに、どの入れ物からも良い物が出る */
  private rareDrop(out: (Slot | null)[], tier: number, mul = 1): void {
    // 設計図：危険な所ほど見つかりやすい
    if (Math.random() < (0.012 + tier * 0.01) * mul) addItem(out, 'blueprint', 1);
    if (Math.random() > (0.02 + tier * 0.01) * mul) return;
    const r = Math.random();
    if (r < 0.45) {
      const pool: WeaponId[] = tier >= 3 ? ['rifle', 'hunting', 'dmr', 'shotgun'] : ['smg', 'shotgun', 'pistol', 'rifle'];
      const wid = pool[Math.floor(Math.random() * pool.length)];
      addItem(out, wid, 1, { mag: 0, ...rollQuality(2 + (Math.random() < 0.25 ? 1 : 0)) });
    } else if (r < 0.75) addItem(out, ATTACHMENTS[Math.floor(Math.random() * ATTACHMENTS.length)], 1);
    else addItem(out, tier >= 3 ? 'pack3' : 'pack2', 1);
  }

  private rollLoot(o: SimObj): (Slot | null)[] {
    // 拠点の収納箱は毎朝の補給・菜園の収穫・褒美がまとめて入るので広め
    const out = emptyBag(o.kind === 'box' ? 12 : o.kind === 'mcrate' || o.kind === 'wcase' || o.kind === 'drop' ? 8 : 6);
    let table = LOOT[o.kind];
    if (!table) return out;
    const tier = o.kind === 'box' ? 0 : o.kind === 'drop' ? 4 : this.tierAt(o.tx, o.ty);
    const R = Math.random;
    let rolls = 1 + Math.floor(R() * 2) + (tier >= 2 ? 1 : 0) + (tier >= 3 ? 1 : 0) + (o.kind === 'drop' ? 2 : 0);
    // まれに「当たり」の入れ物がある（同じ場所でも毎回中身が違う）
    if (R() < 0.06 + tier * 0.02) rolls += 2;
    const rare = (id: string) => id === 'weapon' || id === 'attach' || id === 'parts' || id === 'valuables';
    // 地区の特色：出やすい物資と、その地区だけの専用品
    const dist = o.kind === 'box' || o.kind === 'drop' ? null : districtAt(this.world.districts, o.tx, o.ty);
    const dl = dist ? DISTRICT_LOOT[dist.kind] : null;
    if (dl && dl.extra.length && o.kind !== 'car') table = [...table, ...dl.extra];
    const weights = table.map(([id, w]) => (rare(id) ? w * (0.6 + tier * 0.5) : w) * ((dl?.mul as Record<string, number> | undefined)?.[id] ?? 1));
    const total = weights.reduce((a, b) => a + b, 0);
    for (let r = 0; r < rolls; r++) {
      if (R() < 0.18 - tier * 0.04) continue; // 空振り
      let x = R() * total;
      let row = table[0];
      for (let i = 0; i < table.length; i++) {
        x -= weights[i];
        if (x <= 0) {
          row = table[i];
          break;
        }
      }
      const [id, , min, max] = row;
      if (id === 'weapon') {
        const pool: WeaponId[] = dist?.kind === 'forest' ? ['hunting', 'shotgun', 'hunting', 'pistol'] :
          tier >= 4 ? ['dmr', 'rifle', 'dmr', 'hunting'] : tier >= 3 ? ['rifle', 'shotgun', 'hunting', 'smg', 'dmr'] : tier === 2 ? ['smg', 'shotgun', 'pistol', 'hunting'] : ['pistol', 'smg', 'shotgun'];
        const wid = pool[Math.floor(R() * pool.length)];
        addItem(out, wid, 1, { mag: Math.floor(WEAPON_STATS[wid].magSize * R()), ...rollQuality(this.rollQ(tier, o.kind === 'drop' ? 1 : 0)) });
      } else if (id === 'attach') {
        // 危険な場所ほどレアなアタッチメント（スコープ・サプレッサー）が出やすい
        const pool: ItemId[] = tier >= 3 ? ['scope', 'suppressor', 'holo', 'extmag', 'grip', 'scope', 'suppressor'] : ['holo', 'extmag', 'grip', 'holo', 'suppressor', 'scope'];
        addItem(out, pool[Math.floor(R() * pool.length)], 1);
      } else {
        addItem(out, id, min + Math.floor(R() * (max - min + 1)));
      }
    }
    if (o.kind !== 'box' && o.kind !== 'bag') this.rareDrop(out, tier);
    // ルールの変化：弾・食べ物が半分
    if ((this.mods.has('lowammo') || this.mods.has('lowfood')) && o.kind !== 'box')
      for (let i = 0; i < out.length; i++) {
        const sl = out[i];
        if (!sl) continue;
        const cat = ITEMS[sl.id].cat;
        if ((cat === 'ammo' && this.mods.has('lowammo')) || (cat === 'food' && this.mods.has('lowfood'))) {
          sl.n = Math.floor(sl.n / 2) + (sl.n % 2 && Math.random() < 0.5 ? 1 : 0);
          if (sl.n <= 0) out[i] = null;
        }
      }
    // 冬：食べ物はほとんど見つからない（7 割は空・残りも半分）。秋のうちに備蓄する
    if (this.winter() && o.kind !== 'box' && o.kind !== 'drop')
      for (let i = 0; i < out.length; i++) {
        const sl = out[i];
        if (!sl || ITEMS[sl.id].cat !== 'food') continue;
        if (Math.random() < 0.7) out[i] = null;
        else sl.n = Math.max(1, Math.floor(sl.n / 2));
      }
    return out;
  }

  /** 入れ物は長い時間がたつと（誰も近くにいなければ）中身が補充される。空の袋は消える */
  private updateContainers(dt: number): void {
    if (this.tick % 30 !== 0) return;
    const step = dt * 30;
    for (const o of [...this.world.objects.values()]) {
      if (o.kind === 'bag') {
        const c = this.contents.get(o.id);
        if ((!c || c.every((s) => !s)) && !this.players.some((p) => p.viewing === o.id || p.search?.cid === o.id)) {
          this.world.removeObj(o.id);
          this.contents.delete(o.id);
          this.changed.delete(o.id);
          this.removed.push(o.id);
        }
        continue;
      }
      if (!CONTAINER_KINDS.has(o.kind) || o.kind === 'box' || o.kind === 'drop' || o.ready || o.regrowT <= 0) continue;
      o.regrowT -= step;
      if (o.regrowT > 0) continue;
      const x = (o.tx + 0.5) * TILE;
      const y = (o.ty + 0.5) * TILE;
      if (this.players.some((p) => Math.hypot(p.x - x, p.y - y) < 600)) {
        o.regrowT = 30;
        continue;
      }
      o.ready = 1;
      this.contents.delete(o.id);
      this.changed.add(o.id);
    }
  }

  // ======================== 近接・ダウン・蘇生 ========================

  private swingAxe(p: SimPlayer): void {
    const ms = MELEE_STATS[(p.mel?.id as MeleeId) ?? 'none'] ?? MELEE_STATS.none;
    if (p.stamina < ms.stamina) {
      if (p.warnCd <= 0) {
        this.pop(p, 'スタミナ切れ！', '#c99a5a');
        p.warnCd = 1;
      }
      return;
    }
    p.stamina -= ms.stamina;
    p.staminaDelay = PLAYER.staminaDelay;
    p.swings++;
    this.makeNoise(p.x, p.y, ms.noise, false);
    let hits = 0;
    for (const z of this.zombies) {
      if (p.layer) break;
      if (z.dead || hits >= ms.hits) continue;
      const r = ZOMBIE[z.type].radius;
      const dx = z.x - p.x;
      const dy = z.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > ms.range + r) continue;
      if (Math.abs(angleDiff(p.aim, Math.atan2(dy, dx))) > ms.arc / 2 && d > r + PLAYER.radius) continue;
      // 気づいていない相手への奇襲は大ダメージ
      const sneak = z.state !== 'chase' ? 2.2 : 1;
      this.events.push({ k: 'hit', x: z.x - (dx / (d || 1)) * r * 0.6, y: z.y - (dy / (d || 1)) * r * 0.6, o: p.id, a: Math.atan2(dy, dx), m: 1 });
      this.damageZombie(z, ms.damage * sneak * (p.bf?.strong ? 1.3 : 1), p.id, dx, dy, ms.knock);
      // 近接の手応え：当たると一瞬ひるむ（次の攻撃が遅れる）。巨体はひるみにくい
      z.attackCd = Math.max(z.attackCd, z.type === 'titan' || z.type === 'brute' ? 0.3 : 0.6);
      hits++;
    }
    // 耐久：当てた数だけ減る。尽きたら壊れて、ふつうの斧に戻る
    if (hits && p.mel) {
      const w = (p.mel.w ??= { mag: ms.dur });
      w.mag -= hits;
      if (w.mag <= 0) {
        this.pop(p, `${ms.name}が壊れた！（作業台で修理できたのに…）`, '#e07a60', 'error');
        p.mel = undefined;
      } else if (w.mag === Math.floor(ms.dur * 0.2)) this.pop(p, `${ms.name}が傷んできた（残り 20%）— 作業台で修理`, '#e0a33a');
    }
  }

  /** 近接武器を持ち替える（持っていた物はバッグへ） */
  private equipMelee(p: SimPlayer, idx: number): void {
    const s = p.bag[idx];
    if (!s || !MELEE_STATS[s.id as MeleeId]) return;
    const prev = p.mel;
    p.mel = { id: s.id, n: 1, w: s.w ?? { mag: MELEE_STATS[s.id as MeleeId].dur } };
    p.bag[idx] = prev ?? null;
    p.tool = Tool.Melee;
    this.pop(p, `${MELEE_STATS[s.id as MeleeId].name}を構えた`, '#c9a85a');
  }

  private updateRevive(dt: number): void {
    for (const d of this.players) {
      if (d.status !== 'down') continue;
      const reviver = this.players.find((p) => p !== d && p.status === 'alive' && p.revive && Math.hypot(p.x - d.x, p.y - d.y) <= PLAYER.reviveRange);
      if (reviver) {
        d.reviveProgress += dt * skillMods(reviver.xp).reviveMul * (hasPerk(reviver.xp, 'savior') ? 2 : 1) * (reviver.job === 'medic' ? 1.5 : 1);
        if (d.reviveProgress >= PLAYER.reviveTime) {
          d.status = 'alive';
          d.hp = d.maxHp * (hasPerk(reviver.xp, 'savior') ? 0.6 : PLAYER.reviveHpRatio);
          d.hunger = Math.max(d.hunger, 30);
          d.reviveProgress = 0;
          d.downTimer = 0;
          this.events.push({ k: 'revive', id: d.id, x: d.x, y: d.y });
          this.events.push({ k: 'feed', cat: 'ally', t: `${reviver.name} が ${d.name} を救助した`, c: '#9fc48a' });
          this.gainXp(reviver, 3, 15);
        }
      } else {
        d.reviveProgress = Math.max(0, d.reviveProgress - dt * 1.5);
      }
    }
  }

  private damagePlayer(p: SimPlayer, dmg: number): void {
    if (p.status !== 'alive' || (p.away || p.layer)) return;
    if (p.sleeping) this.wake(p, '襲われて飛び起きた！');
    if (p.veh) dmg *= 0.5; // 車の中は守られている
    p.hp -= dmg;
    p.search = null; // 攻撃されたら探索は中断
    p.climb = null;
    this.events.push({ k: 'phit', id: p.id });
    this.events.push({ k: 'dmg', x: p.x, y: p.y - 20, v: Math.round(dmg), p: true });
    if (p.hp <= 0) this.downPlayer(p);
  }

  private downPlayer(p: SimPlayer): void {
    if (p.veh) this.exitVehicle(p, true);
    p.hp = 0;
    p.status = 'down';
    p.downTimer = PLAYER.downTime;
    p.reviveProgress = 0;
    p.fire = false;
    p.dashTime = 0;
    p.reloadT = 0;
    p.viewing = 0;
    p.storage = 0;
    this.events.push({ k: 'down', id: p.id, x: p.x, y: p.y });
    const where = locationAt(this.world.locations, Math.floor(p.x / TILE), Math.floor(p.y / TILE))?.name ?? `拠点の${directionName(p.x / TILE, p.y / TILE)}・${Math.round(Math.hypot(p.x / TILE - BASE_TX, p.y / TILE - BASE_TY))}m`;
    if (this.players.length > 1) this.events.push({ k: 'feed', cat: 'danger', t: `${p.name} がダウン！（${where}）コンパスの SOS へ。[E] 長押しで救助（${PLAYER.downTime}秒以内）`, c: '#e07a60', snd: 'alarm' });
  }

  /** 戦闘不能：持ち物をすべてその場の袋に落とす（仲間が回収できる） */
  private killPlayer(p: SimPlayer): void {
    p.status = 'dead';
    p.downTimer = 0;
    p.reviveProgress = 0;
    const bag = this.groundBag(p.x, p.y);
    if (bag) {
      const c = this.contents.get(bag.id)!;
      while (c.length < 20) c.push(null);
      for (const s of p.bag) if (s) addItem(c, s.id, s.n, s.w);
      if (p.prim) addItem(c, p.prim.id, 1, p.prim.w);
      if (p.sec) addItem(c, p.sec.id, 1, p.sec.w);
    }
    p.bag = emptyBag();
    p.prim = null;
    p.sec = null;
    this.events.push({ k: 'dead', id: p.id });
    this.events.push({ k: 'pop', x: p.x, y: p.y - 30, t: '持ち物を落とした', c: '#c98070', id: p.id });
  }

  // ======================== 騒音（ゾンビの聴覚） ========================

  /** 音を立てる：範囲内のゾンビが音のした場所を調べに来る（近い銃声は即追跡） */
  private makeNoise(x: number, y: number, radius: number, gunshot: boolean): void {
    if (this.quiet) return;
    radius *= this.noiseMul;
    radius *= this.weatherMul('noise');
    // 夜の静けさ：屋外の物音は遠くまで響き、感染体も鋭くなる
    if (this.phase === 'night' && !INDOOR_FLOORS.has(this.world.terrainAt(Math.floor(x / TILE), Math.floor(y / TILE)))) radius *= 1.25;
    if (gunshot && radius >= 300) this.events.push({ k: 'noise', x, y, r: radius });
    for (const z of this.zombies) {
      if (z.state === 'chase') continue;
      const d = Math.hypot(z.x - x, z.y - y);
      if (d > radius) continue;
      // 壁越しの小さな音は届きにくい
      if (!gunshot && d > radius * 0.5 && !this.world.lineClear(z.x, z.y, x, y)) continue;
      z.state = 'investigate';
      z.stateT = 12;
      z.targetX = x + (Math.random() - 0.5) * 60;
      z.targetY = y + (Math.random() - 0.5) * 60;
      if (gunshot && d < radius * 0.35) this.startChase(z);
    }
  }

  private lastScream = new Map<number, number>();

  private startChase(z: SimZombie): void {
    if (z.state !== 'chase') this.events.push({ k: 'alert', x: z.x, y: z.y });
    // 叫び屋：獲物を見つけると叫び、遠くのゾンビまで呼び寄せる（10秒に1回）
    if (z.type === 'screamer' && z.state !== 'chase' && this.time - (this.lastScream.get(z.id) ?? -99) > 10) {
      this.lastScream.set(z.id, this.time);
      this.events.push({ k: 'scream', x: z.x, y: z.y });
      z.state = 'chase';
      this.makeNoise(z.x, z.y, 760, true);
      for (const p of this.players)
        if (p.status === 'alive' && Math.hypot(p.x - z.x, p.y - z.y) < 900) this.events.push({ k: 'feed', t: '叫び屋が叫んだ — 周りのゾンビが集まってくる', c: '#e0905e', id: p.id, cat: 'danger' });
    }
    z.state = 'chase';
    z.stateT = 6;
  }

  // ======================== フローフィールド（追跡用の経路） ========================

  private enterCost(i: number): number {
    const t = this.world.terrain[i];
    // 経路計算はアクティブなチャンクの中だけ（広い地図全体を毎回たどらない）
    {
      const x = i % MAP_W;
      const y = (i - x) / MAP_W;
      if (!this.chunkActive[Math.floor(y / CHUNK) * CHUNKS_X + Math.floor(x / CHUNK)]) return -1;
    }
    if (t === T_WALL || t === T_WINDOW || t === T_FENCE || t === T_WATER) return -1;
    const x = i % MAP_W;
    const y = (i - x) / MAP_W;
    // 拠点（安全地帯）にはゾンビは入らない
    const sh = SAFEHOUSE;
    if (!this.hordeNight && x >= sh.x && y >= sh.y && x < sh.x + sh.w && y < sh.y + sh.h) return -1;
    const o = this.world.objAt(x, y);
    // 浅瀬は遅いので遠回りでも橋を選びがち
    if (!o) return t === T_SHALLOW ? 2.5 : 1;
    if (BREAKABLE_KINDS.has(o.kind) && objIsSolid(o)) return 3 + o.hp / 35;
    return objIsSolid(o) ? -1 : 1;
  }

  /** 流れ場：何フレームかに分けて計算し、できあがったら差し替える（一度に全部解くと 1 フレームが重くなる） */
  private flowBuf: Float64Array | null = null;
  private flowRun: { heap: MinHeap; dist: Float64Array } | null = null;
  private computeFlow(): void {
    if (this.flowRun) return; // 前の計算がまだ途中
    const dist = (this.flowBuf ??= new Float64Array(MAP_W * MAP_H));
    dist.fill(Infinity);
    const heap = new MinHeap();
    for (const p of this.players) {
      if (p.status !== 'alive' || (p.away || p.layer) || this.safeIn(p.x, p.y)) continue;
      const i = Math.floor(p.y / TILE) * MAP_W + Math.floor(p.x / TILE);
      dist[i] = 0;
      heap.push(0, i);
    }
    if (heap.size === 0) {
      this.flow.fill(Infinity);
      return;
    }
    this.flowCost.fill(-2);
    this.flowRun = { heap, dist };
    this.pumpFlow(FLOW_BUDGET);
  }

  private pumpFlow(budget: number): void {
    const run = this.flowRun;
    if (!run) return;
    const { heap, dist } = run;
    const cost = this.flowCost;
    const getCost = (i: number) => {
      if (cost[i] === -2) cost[i] = this.enterCost(i);
      return cost[i];
    };
    while (heap.size > 0 && budget-- > 0) {
      const [d, i] = heap.pop();
      if (d > dist[i]) continue;
      const x = i % MAP_W;
      const y = (i - x) / MAP_W;
      for (const [dx, dy, w] of NEIGHBORS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
        const j = ny * MAP_W + nx;
        const c = getCost(j);
        if (c < 0) continue;
        if (dx && dy && (getCost(y * MAP_W + nx) !== 1 || getCost(ny * MAP_W + x) !== 1)) continue;
        const nd = d + c * w;
        // 遠すぎる所は計算しない（そこにいる感染体は眠っているか、まっすぐ向かう）
        if (nd > FLOW_MAX) continue;
        if (nd < dist[j]) {
          dist[j] = nd;
          heap.push(nd, j);
        }
      }
    }
    if (heap.size === 0) {
      // できあがり：差し替える
      this.flowBuf = this.flow;
      this.flow = dist;
      this.flowRun = null;
    }
  }

  // ======================== ゾンビの配置と補充 ========================

  private locTarget(loc: Location): number {
    // 拠点近く（★1）は少なめ、遠いほど多い
    return Math.round(((loc.w * loc.h) / 28) * (0.45 + 0.42 * loc.tier));
  }

  // ======================== チャンク管理 ========================

  private chunkOf(x: number, y: number): number {
    const cx = Math.min(CHUNKS_X - 1, Math.max(0, Math.floor(x / TILE / CHUNK)));
    const cy = Math.min(CHUNKS_Y - 1, Math.max(0, Math.floor(y / TILE / CHUNK)));
    return cy * CHUNKS_X + cx;
  }

  /** ゾンビがアクティブなチャンクにいるか */
  zActive(z: { x: number; y: number }): boolean {
    return this.chunkActive[this.chunkOf(z.x, z.y)] === 1;
  }

  /** プレイヤーの周囲のチャンクをアクティブにし、新しく入ったチャンクにはゾンビを配置、離れたチャンクの雑魚は片付ける */
  private updateChunks(initial: boolean): void {
    const next = new Uint8Array(CHUNKS_X * CHUNKS_Y);
    for (const p of this.players) {
      if (p.status === 'dead') continue;
      const c = this.chunkOf(p.x, p.y);
      const pcx = c % CHUNKS_X;
      const pcy = (c - pcx) / CHUNKS_X;
      for (let dy = -ACTIVE_R; dy <= ACTIVE_R; dy++)
        for (let dx = -ACTIVE_R; dx <= ACTIVE_R; dx++) {
          const x = pcx + dx;
          const y = pcy + dy;
          if (x >= 0 && y >= 0 && x < CHUNKS_X && y < CHUNKS_Y) next[y * CHUNKS_X + x] = 1;
        }
    }
    let active = 0;
    for (let i = 0; i < next.length; i++) {
      if (next[i]) active++;
      if (next[i] && !this.chunkActive[i]) {
        this.chunkActive[i] = 1;
        this.stats.activations++;
        // 長く離れていたチャンクだけ湧き直す
        if (this.time - this.chunkSeeded[i] > 150) {
          this.chunkSeeded[i] = this.time;
          this.seedChunk(i, initial);
        }
      } else if (!next[i] && this.chunkActive[i]) {
        this.chunkActive[i] = 0;
        this.stats.deactivations++;
        this.chunkSeeded[i] = this.time; // 離れた時刻から数える
      }
    }
    this.stats.active = active;
    // 非アクティブなチャンクの、追跡していない雑魚は片付ける（数を抑える）
    let removed = 0;
    for (const z of this.zombies) {
      if (z.dead || z.keep || z.state === 'chase' || this.zActive(z)) continue;
      z.dead = true;
      removed++;
    }
    this.stats.despawned += removed;
    if (initial) this.flowTimer = 0;
  }

  /** チャンクにゾンビを配置：中にあるロケーションの見張り＋野外の徘徊者（遠いほど多く強い） */
  private seedChunk(i: number, initial: boolean): void {
    const cx = i % CHUNKS_X;
    const cy = (i - cx) / CHUNKS_X;
    const x0 = cx * CHUNK;
    const y0 = cy * CHUNK;
    const minDist = initial ? 420 : 560;
    let room = REGION_MAX - this.regionCount(i);
    for (const loc of this.world.locations) {
      if (loc.kind === 'base') continue;
      const lcx = loc.x + loc.w / 2;
      const lcy = loc.y + loc.h / 2;
      if (lcx < x0 || lcy < y0 || lcx >= x0 + CHUNK || lcy >= y0 + CHUNK) continue;
      const n = this.locTarget(loc);
      for (let k = 0; k < n && this.zombies.length < MAX_ZOMBIES && room > 0; k++, room--) this.spawnIn(loc, minDist);
    }
    const mid = Math.hypot(x0 + CHUNK / 2 - BASE_TX, y0 + CHUNK / 2 - BASE_TY);
    const tier = tierAtDistance(mid);
    const edge = edgeDistance(x0 + CHUNK / 2, y0 + CHUNK / 2) < EDGE_BAND ? 2 : 0;
    const cd = districtAt(this.world.districts, x0 + CHUNK / 2, y0 + CHUNK / 2);
    const dens = cd ? DISTRICT_ZOMBIES[cd.kind].density : 1;
    const wanderers = mid < 16 ? 0 : Math.round((tier + edge + (this.phase === 'night' ? 1 : 0)) * dens * this.zoneDensity(x0 + CHUNK / 2, y0 + CHUNK / 2));
    for (let k = 0; k < wanderers && this.zombies.length < MAX_ZOMBIES && room > 0; k++, room--) this.spawnOutdoorIn(i, minDist);
  }

  /** チャンク i のまわり（±ACTIVE_R チャンク）にいるゾンビの数 */
  private regionCount(i: number): number {
    const cx = i % CHUNKS_X;
    const cy = (i - cx) / CHUNKS_X;
    const W = CHUNK * TILE;
    const x0 = (cx - ACTIVE_R) * W;
    const y0 = (cy - ACTIVE_R) * W;
    const x1 = (cx + ACTIVE_R + 1) * W;
    const y1 = (cy + ACTIVE_R + 1) * W;
    let n = 0;
    for (const z of this.zombies) if (!z.dead && z.x >= x0 && z.y >= y0 && z.x < x1 && z.y < y1) n++;
    return n;
  }



  /** 危険度と地区からゾンビの種類を選ぶ（例：軍用地は感染兵士、工業地区は巨漢と膨張体） */
  private typeAt(tier: number, tx: number, ty: number): ZombieType {
    const t0 = this.typeAtBase(tier, tx, ty);
    // 地域の脅威：港町は膨張体・酸を吐く者、山岳は大男・走る者が多い
    if (this.region === 'port' && t0 === 'walker' && Math.random() < 0.25) return Math.random() < 0.5 ? 'bloater' : 'spitter';
    if (this.region === 'mountain' && t0 === 'walker' && Math.random() < 0.3) return Math.random() < 0.4 ? 'brute' : 'runner';
    return t0;
  }
  private typeAtBase(tier: number, tx: number, ty: number): ZombieType {
    const d = districtAt(this.world.districts, tx, ty);
    if (!d) return this.typeForTier(tier);
    tier = this.boostTier(tier);
    const tr = DISTRICT_ZOMBIES[d.kind];
    const base = BASE_ZOMBIE_WEIGHTS[Math.max(1, Math.min(4, tier))];
    const w: [ZombieType, number][] = [];
    for (const t of ['walker', 'runner', 'brute', 'soldier', 'bloater', 'screamer', 'crawler', 'spitter'] as ZombieType[]) {
      const v = (base[t] ?? 0) * (tr.mul[t] ?? 1) + (tr.add[t] ?? 0) * (tier >= 2 ? 1 : 0.4);
      if (v > 0) w.push([t, v]);
    }
    let r = Math.random() * w.reduce((a, [, v]) => a + v, 0);
    for (const [t, v] of w) if ((r -= v) <= 0) return t;
    return 'walker';
  }

  // ======================== 冬 ========================
  winter(): boolean {
    return seasonDay(this.day) >= this.winterStart();
  }
  /** 雪の足跡：外を歩くと残る。うろついている感染体が新しい足跡を見つけると、たどって来る */
  private tracks: { x: number; y: number; t: number; id: number }[] = [];
  private updateTracks(): void {
    if (!this.winter()) {
      if (this.tracks.length) this.tracks = [];
      return;
    }
    for (const p of this.players) {
      if (p.status !== 'alive' || p.veh || (p.away || p.layer)) continue;
      if (INDOOR_FLOORS.has(this.world.terrainAt(Math.floor(p.x / TILE), Math.floor(p.y / TILE)))) continue;
      const last = this.lastTrack.get(p.id);
      if (last && Math.hypot(last.x - p.x, last.y - p.y) < 60) continue;
      const tr = { x: p.x, y: p.y, t: this.time, id: p.id };
      this.tracks.push(tr);
      this.lastTrack.set(p.id, tr);
    }
    while (this.tracks.length && this.time - this.tracks[0].t > 30) this.tracks.shift();
    if (this.tracks.length > 400) this.tracks.splice(0, this.tracks.length - 400);
  }
  private lastTrack = new Map<number, { x: number; y: number }>();
  /** うろついている感染体が足跡を見つけたら、その先（新しい方）へ向かう */
  private followTracks(z: SimZombie): void {
    if (!this.tracks.length || z.state === 'chase' || z.type === 'titan') return;
    for (let i = this.tracks.length - 1; i >= 0; i--) {
      const tr = this.tracks[i];
      if (Math.abs(tr.x - z.x) > 110 || Math.abs(tr.y - z.y) > 110) continue;
      if (Math.hypot(tr.x - z.x, tr.y - z.y) > 110) continue;
      // 同じ人の、もっと新しい足跡（数歩先）へ
      let next = tr;
      for (let k = i + 1, n = 0; k < this.tracks.length && n < 4; k++) if (this.tracks[k].id === tr.id) ((next = this.tracks[k]), n++);
      z.state = 'investigate';
      z.stateT = 6;
      z.targetX = next.x;
      z.targetY = next.y;
      z.alert = 1;
      return;
    }
  }

  // ======================== 拠点の電気 ========================
  /** いま光っている投光器（夜・電気あり）と、鳴らせる警報 */
  lit: { x: number; y: number }[] = [];
  private alarms: { o: SimObj; t: number }[] = [];

  /** 夜の始まり（と夜中の給油）：燃料のある発電機が一晩動き、近くの投光器・警報に電気が届く */
  private powerUp(): void {
    const gens = [...this.world.objects.values()].filter((o) => o.kind === 'gen');
    for (const g of gens)
      if (!g.regrowT && g.ready > 0) {
        g.ready--;
        g.regrowT = 1;
        this.changed.add(g.id);
      }
    const running = gens.filter((g) => g.regrowT === 1);
    const powered = (o: SimObj) => running.some((g) => Math.hypot(g.tx - o.tx, g.ty - o.ty) <= 14);
    this.lit = [];
    this.alarms = [];
    for (const o of this.world.objects.values()) {
      if (o.kind !== 'flood' && o.kind !== 'alarm') continue;
      const on = powered(o) ? 1 : 0;
      if (o.ready !== on) {
        o.ready = on;
        this.changed.add(o.id);
      }
      if (!on) continue;
      if (o.kind === 'flood') this.lit.push({ x: (o.tx + 0.5) * TILE, y: (o.ty + 0.5) * TILE });
      else this.alarms.push({ o, t: 0 });
    }
    if (this.lit.length) this.run.powered = true;
    if (running.length) this.events.push({ k: 'feed', cat: 'info', t: `発電機が動いている — 投光器 ${this.lit.length}・警報 ${this.alarms.length}（残りの燃料 ${running.map((g) => g.ready).join('/')} 晩分）`, c: '#e0c060' });
  }

  private powerDown(): void {
    for (const o of this.world.objects.values()) {
      if ((o.kind === 'gen' && o.regrowT) || ((o.kind === 'flood' || o.kind === 'alarm') && o.ready)) {
        if (o.kind === 'gen') o.regrowT = 0;
        else o.ready = 0;
        this.changed.add(o.id);
      }
    }
    this.lit = [];
    this.alarms = [];
  }

  inLight(x: number, y: number): boolean {
    for (const l of this.lit) if (Math.abs(l.x - x) < 280 && Math.abs(l.y - y) < 280 && Math.hypot(l.x - x, l.y - y) < 280) return true;
    return false;
  }

  /** 警報：近づく感染体を方角つきで知らせる（20 秒に 1 回）。壊れた機器は外す */
  private updatePower(dt: number): void {
    if (this.tick % 15 !== 0) return;
    this.lit = this.lit.filter((l) => this.world.objAt(Math.floor(l.x / TILE), Math.floor(l.y / TILE))?.kind === 'flood');
    this.alarms = this.alarms.filter((a) => this.world.objects.get(a.o.id));
    for (const a of this.alarms) {
      a.t -= dt * 15;
      if (a.t > 0) continue;
      const ax = (a.o.tx + 0.5) * TILE;
      const ay = (a.o.ty + 0.5) * TILE;
      const n = this.zombies.filter((z) => !z.dead && Math.abs(z.x - ax) < 240 && Math.abs(z.y - ay) < 240).length;
      if (!n) continue;
      a.t = 20;
      this.events.push({ k: 'feed', cat: 'danger', t: `警報：拠点の${directionName(a.o.tx, a.o.ty)}側に感染体 ${n} 体！`, c: '#e0583e', snd: 'alarm' });
    }
  }

  // ======================== 協力の仕掛け ========================
  /** シャッター付きの箱：二人でレバーを引く（3 秒以内）か、ひとりなら鍵を壊す */
  locks = new Map<number, { levers: number[]; pulled: Map<number, number> }>();

  private pullLever(p: SimPlayer, lever: SimObj): void {
    const entry = [...this.locks.entries()].find(([, v]) => v.levers.includes(lever.id));
    if (!entry) return this.pop(p, 'レバーはもう動かない（シャッターは開いている）', '#cccccc');
    const [crate, lk] = entry;
    lk.pulled.set(lever.id, this.time);
    lever.ready = 1;
    this.changed.add(lever.id);
    this.events.push({ k: 'smash', x: (lever.tx + 0.5) * TILE, y: (lever.ty + 0.5) * TILE, kind: 'lever' });
    const both = lk.levers.every((id) => this.time - (lk.pulled.get(id) ?? -99) <= 3);
    if (both) {
      this.locks.delete(crate);
      this.events.push({ k: 'feed', cat: 'up', t: 'シャッターが開いた！（二人でレバーを引いた）', c: '#e0c060', snd: 'clear' });
      for (const q of this.players) if (q.status === 'alive') this.gainXp(q, 1, 10);
    } else this.pop(p, 'レバーを引いた — 3 秒以内にもう 1 つのレバーも（仲間と同時に）', '#e0c060');
    // 引いたレバーは少しして戻る
    setTimeout(() => {
      lever.ready = 0;
      this.changed.add(lever.id);
    }, 3000);
  }

  /** ひとりの代わりの手段：工具で静かに（20 秒）／バールで速く（8 秒・大きな音） */
  private cutLock(p: SimPlayer, crate: SimObj): void {
    const bar = p.mel?.id === 'crowbar' && p.tool === Tool.Melee;
    if (!bar && countItem(p.bag, 'tools') < 1)
      return this.pop(p, 'シャッターが閉まっている：離れた 2 つのレバーを仲間と同時に引く／ひとりなら工具セットかバールで鍵を壊す', '#e0c060', 'error');
    p.search = { cid: crate.id, t: 0, dur: bar ? 8 : 20, x: p.x, y: p.y, loud: bar };
    this.pop(p, bar ? 'バールで鍵を壊している（8 秒・大きな音）' : '工具セットで鍵を外している（20 秒）', '#e0c060');
  }

  /** 窓を越える：仲間がそばにいれば肩車ですぐ。ひとりなら 4 秒よじ登る */
  private tryWindow(p: SimPlayer): boolean {
    const ca = Math.cos(p.aim);
    const sa = Math.sin(p.aim);
    for (const reach of [0.7, 1.2]) {
      const wx = Math.floor((p.x + ca * reach * TILE) / TILE);
      const wy = Math.floor((p.y + sa * reach * TILE) / TILE);
      if (this.world.terrainAt(wx, wy) !== T_WINDOW) continue;
      // 窓の向こう側
      const dx = Math.abs(ca) > Math.abs(sa) ? Math.sign(ca) : 0;
      const dy = dx ? 0 : Math.sign(sa);
      const ox = wx + dx;
      const oy = wy + dy;
      if (this.world.solid(ox, oy)) return false;
      const toX = (ox + 0.5) * TILE;
      const toY = (oy + 0.5) * TILE;
      const ally = this.players.some((q) => q !== p && q.status === 'alive' && !q.away && Math.hypot(q.x - p.x, q.y - p.y) < 70);
      if (ally) {
        p.x = toX;
        p.y = toY;
        this.pop(p, '肩車で窓を越えた', '#c9e08a');
      } else {
        p.climb = { t: 0, dur: 4, x: p.x, y: p.y, toX, toY };
        this.pop(p, 'ひとりで窓をよじ登っている（4 秒・動くと中断）', '#cccccc');
      }
      return true;
    }
    return false;
  }

  // ======================== 生存者の救出・物資の車列 ========================
  /** 拠点にいる生存者の役割（毎朝の物資が増える） */
  survivors: string[] = [];
  npcs: { id: number; x: number; y: number; a: number; hp: number; role: string; follow: number; siteId: number }[] = [];
  private npcSeq = 1;

  private newSurvivorSite(): (SiteSnap & { guards: boolean }) | null {
    const cands = this.world.locations.map((l, i) => ({ l, i })).filter(({ l }) => l.kind !== 'base' && l.kind !== 'ruin' && l.tier >= 1 && l.tier <= 3);
    for (let t = 0; t < 10 && cands.length; t++) {
      const { l, i } = cands.splice(Math.floor(Math.random() * cands.length), 1)[0];
      const spot = this.crateSpot(i);
      if (!spot) continue;
      const roles = ['cook', 'gunsmith', 'nurse', 'scav'];
      const role = roles[Math.floor(Math.random() * roles.length)];
      const st = { id: this.siteSeq++, kind: 'survivor' as const, name: `${l.name}に取り残された${ROLE_NAME[role]}`, tx: spot[0], ty: spot[1], crate: 0, guards: false };
      this.npcs.push({ id: this.npcSeq++, x: (spot[0] + 0.5) * TILE, y: (spot[1] + 0.5) * TILE, a: 0, hp: 100, role, follow: -1, siteId: st.id });
      return st;
    }
    return null;
  }

  private newConvoySite(): (SiteSnap & { guards: boolean; crates?: number[] }) | null {
    // 道路の上に、物資を積んだ車列（箱 3 つ）。夕方には去る
    for (let t = 0; t < 60; t++) {
      const x = 20 + Math.floor(Math.random() * (MAP_W - 40));
      const y = 20 + Math.floor(Math.random() * (MAP_H - 40));
      if (this.world.terrainAt(x, y) !== T_ROAD || tierAtDistance(Math.hypot(x - BASE_TX, y - BASE_TY)) < 2) continue;
      if (![0, 1, 2].every((k) => this.world.terrainAt(x + k, y) === T_ROAD && !this.world.objAt(x + k, y))) continue;
      const crates: number[] = [];
      for (let k = 0; k < 3; k++) {
        const o: SimObj = { id: this.nextObjId++, kind: 'mcrate', tx: x + k, ty: y, hp: 1, maxHp: 1, ready: 1, regrowT: 0 };
        this.world.setObj(o);
        this.changed.add(o.id);
        const c = emptyBag(8);
        addItem(c, (['ammo762', 'ammo9', 'shells'] as ItemId[])[k], 20 + Math.floor(Math.random() * 20));
        addItem(c, (['can', 'mre', 'medkit'] as ItemId[])[k], k === 2 ? 1 : 3);
        addItem(c, (['parts', 'fuel', 'electronics'] as ItemId[])[k], 2);
        if (Math.random() < 0.35) addItem(c, ATTACHMENTS[Math.floor(Math.random() * ATTACHMENTS.length)], 1);
        this.contents.set(o.id, c);
        crates.push(o.id);
      }
      return { id: this.siteSeq++, kind: 'convoy', name: `${directionName(x, y)}の道で立ち往生した物資の車列`, tx: x + 1, ty: y, crate: crates[1], crates, guards: false };
    }
    return null;
  }

  /** 生存者に話しかける：ついてくる／待つ */
  private talkNpc(p: SimPlayer): boolean {
    const n = this.npcs.find((q) => Math.hypot(q.x - p.x, q.y - p.y) < 60);
    if (!n) return false;
    if (n.follow === p.id) {
      n.follow = -1;
      this.pop(p, `${ROLE_NAME[n.role]}：「ここで待っている」`, '#9fd0f0');
    } else {
      n.follow = p.id;
      this.pop(p, `${ROLE_NAME[n.role]}：「助かった…ついていく！」 拠点まで連れて帰れ`, '#9fd0f0', 'level');
    }
    return true;
  }

  private updateNpcs(dt: number): void {
    if (!this.npcs.length) return;
    for (const n of this.npcs) {
      const lead = this.players.find((q) => q.id === n.follow && q.status === 'alive');
      if (lead) {
        const d = Math.hypot(lead.x - n.x, lead.y - n.y);
        if (d > 56) {
          const sp = Math.min(PLAYER.speed * 0.95, d * 3);
          const ax = (lead.x - n.x) / d;
          const ay = (lead.y - n.y) / d;
          moveCircle(n, ax * sp * dt, ay * sp * dt, 12, this.world);
          n.a = Math.atan2(ay, ax);
        }
        // 遠く離れすぎたら、その場で待つ
        if (d > 700) n.follow = -1;
      }
      // 感染体に触れられると傷つく
      for (const z of this.zombies) {
        if (z.dead || Math.abs(z.x - n.x) > 40 || Math.abs(z.y - n.y) > 40) continue;
        if (z.attackCd > 0 || Math.hypot(z.x - n.x, z.y - n.y) > ZOMBIE[z.type].radius + 16) continue;
        // プレイヤーと同じように殴る（攻撃の間隔あり）
        n.hp -= ZOMBIE[z.type].damage;
        z.attackCd = ZOMBIE[z.type].attackInterval;
        z.atk++;
        z.angle = Math.atan2(n.y - z.y, n.x - z.x);
      }
      // 拠点に着いた：保護
      if (inBase(n.x, n.y)) {
        n.hp = -999;
        this.survivors.push(n.role);
        this.people.push(makePerson(n.role, this.people));
        this.moraleAdd(5);
        this.run.survivors++;
        this.events.push({ k: 'banner', t: '生存者を保護した', s: `${ROLE_NAME[n.role]}が拠点に加わった — 毎朝、収納箱に${ROLE_GIFT[n.role]}を入れてくれる`, c: '#9fd0f0', snd: 'clear' });
        for (const q of this.players) if (q.status === 'alive') this.gainXp(q, 3, 30);
      } else if (n.hp <= 0) this.events.push({ k: 'feed', cat: 'danger', t: `${ROLE_NAME[n.role]}が感染体に襲われた…`, c: '#e07a60' });
    }
    this.npcs = this.npcs.filter((n) => n.hp > 0);
  }

  // ======================== 手記と隠し物資 ========================
  /** これまでに読んだ手記の数（話の続き・戦績） */
  notesRead = 0;
  /** 手記を読む：話の続きと、隠し物資の場所（地図に印） */
  private readNote(p: SimPlayer, idx: number): void {
    const s = p.bag[idx];
    if (!s || s.id !== 'note') return;
    s.n--;
    if (s.n <= 0) p.bag[idx] = null;
    const n = this.notesRead % NOTES.length;
    this.notesRead++;
    // 隠し物資：まだ使っていない施設（近い所から遠い所まで）
    const used = new Set([...this.sites, ...this.rsites].map((x) => `${x.tx},${x.ty}`));
    const cands = this.world.locations.map((l, i) => ({ l, i })).filter(({ l }) => l.kind !== 'base' && l.tier <= 3 && !used.has(`${l.x},${l.y}`));
    let place = '';
    for (let t = 0; t < 12 && cands.length; t++) {
      const { l, i } = cands.splice(Math.floor(Math.random() * cands.length), 1)[0];
      const spot = this.crateSpot(i);
      if (!spot) continue;
      const o: SimObj = { id: this.nextObjId++, kind: 'crate', tx: spot[0], ty: spot[1], hp: 1, maxHp: 1, ready: 1, regrowT: 0 };
      this.world.setObj(o);
      this.changed.add(o.id);
      const c = emptyBag(8);
      addItem(c, 'can', 2 + Math.floor(Math.random() * 2));
      addItem(c, Math.random() < 0.5 ? 'ammo9' : 'ammo762', 15 + Math.floor(Math.random() * 15));
      addItem(c, Math.random() < 0.5 ? 'bandage' : 'medkit', Math.random() < 0.5 ? 2 : 1);
      addItem(c, (['parts', 'tools', 'electronics', 'gunpowder'] as ItemId[])[Math.floor(Math.random() * 4)], 2);
      if (Math.random() < 0.3) addItem(c, 'upkit', 1);
      this.contents.set(o.id, c);
      place = l.name;
      this.rsites.push({ id: this.siteSeq++, kind: 'stash', name: `${l.name}の隠し物資`, tx: spot[0], ty: spot[1], crate: o.id, guards: false });
      break;
    }
    const note = NOTES[n];
    this.codex('note', String(n + 1));
    this.events.push({ k: 'note', id: p.id, n: n + 1, title: note.title, text: note.text.replace('{loc}', place || 'どこか') });
    if (place) this.events.push({ k: 'feed', cat: 'info', t: `${p.name} が手記を読んだ（${this.notesRead}/${NOTES.length}）— ${place}に隠し物資（地図に◆）`, c: '#7fd8d0' });
  }

  // ======================== 精鋭の特性 ========================
  /** 再生：3 秒傷つかなければ毎秒 5% 回復（撃ち続けて一気に倒す）。突進：構えてから飛びかかる（横に避ける） */
  private updateTrait(z: SimZombie, dt: number, near: { p: SimPlayer; d: number } | null): void {
    if (z.trait === 'regen' && z.hp < z.maxHp && this.time - (z.hurtT ?? -99) > 3) z.hp = Math.min(z.maxHp, z.hp + z.maxHp * 0.05 * dt);
    if (z.trait !== 'dash') return;
    z.dashCd = (z.dashCd ?? 2) - dt;
    if ((z.teleT ?? 0) > 0 && z.tele === 5) {
      z.teleT! -= dt;
      if (z.teleT! <= 0) {
        z.tele = 0;
        // 構えたときの向きへ飛ぶ（構えの間に横へずれれば外れる）
        // 構えたときの相手の位置まで届く勢い（勢いは毎秒 e^-6 で落ちるので 距離×6.3）
        const imp = Math.min(2300, Math.max(700, (z.dashD ?? 250) * 6.3));
        z.kx += Math.cos(z.angle) * imp;
        z.ky += Math.sin(z.angle) * imp;
        z.dashCd = 3.5;
      }
      return;
    }
    if (near && z.state === 'chase' && z.dashCd <= 0 && near.d > 110 && near.d < 360 && this.world.lineWalkable(z.x, z.y, near.p.x, near.p.y)) {
      z.tele = 5;
      z.teleT = 0.5;
      z.dashD = near.d;
      z.angle = Math.atan2(near.p.y - z.y, near.p.x - z.x);
    }
  }

  // ======================== 這う者・酸を吐く者 ========================
  /** 這う者：伏せたまま動かない。近づいた人に、ぴくっと動いてから噛みつく（出血） */
  private updateCrawler(z: SimZombie, dt: number, near: { p: SimPlayer; d: number } | null): boolean {
    if ((z.teleT ?? 0) > 0) {
      z.teleT! -= dt;
      if (z.teleT! > 0) return true;
      z.tele = 0;
      if (near && near.d < 100) {
        this.damagePlayer(near.p, ZOMBIE.crawler.damage * (z.elite ? 1.4 : 1));
        this.injure(near.p, 0, 0.6);
        this.pop(near.p, '足を噛まれた！', '#e07a60');
      }
      z.atk++;
      z.attackCd = ZOMBIE.crawler.attackInterval;
      this.startChase(z);
      return true;
    }
    if (near && near.d < 72 && z.attackCd <= 0) {
      z.tele = 3;
      z.teleT = 0.45;
      z.angle = Math.atan2(near.p.y - z.y, near.p.x - z.x);
      return true;
    }
    // 待ち伏せ：撃たれるか、すぐ近く（200px）に来るまでは伏せたまま動かない
    if (z.hp >= z.maxHp && (!near || near.d > 200)) return true;
    return z.state !== 'chase';
  }

  /** 酸を吐く者：間合いを保ち、構えてから酸を放る（着いた所に酸だまり）。近寄られると下がる */
  private updateSpitter(z: SimZombie, dt: number, near: { p: SimPlayer; d: number } | null): boolean {
    z.spitCd = (z.spitCd ?? 1.5) - dt;
    if ((z.teleT ?? 0) > 0) {
      z.teleT! -= dt;
      if (near) z.angle = Math.atan2(near.p.y - z.y, near.p.x - z.x);
      if (z.teleT! > 0) return true;
      z.tele = 0;
      if (near) {
        // いる場所に吐く（飛ぶのに時間がかかるので、動き続ければ避けられる）
        const tx = near.p.x;
        const ty = near.p.y;
        const dur = 0.55 + near.d / 900;
        this.spits.push({ sx: z.x, sy: z.y, tx, ty, t: dur, dur });
      }
      z.spitCd = 3.4;
      return true;
    }
    if (z.state !== 'chase' || !near) return false;
    const clear = this.world.lineClear(z.x, z.y, near.p.x, near.p.y);
    if (clear && near.d > 150 && near.d < 430 && z.spitCd <= 0 && this.zActive(z)) {
      z.tele = 4;
      z.teleT = 0.7;
      return true;
    }
    // 近すぎたら下がる
    if (clear && near.d < 210) {
      const sp = (this.phase === 'night' ? ZOMBIE.spitter.nightSpeed : ZOMBIE.spitter.daySpeed) * z.speedMul * 0.9;
      const ax = (z.x - near.p.x) / (near.d || 1);
      const ay = (z.y - near.p.y) / (near.d || 1);
      moveCircle(z, ax * sp * dt, ay * sp * dt, ZOMBIE.spitter.radius, this.world);
      z.angle = Math.atan2(-ay, -ax);
      // 追い詰められたら殴り返す
      if (near.d < ZOMBIE.spitter.radius + PLAYER.radius + 6 && z.attackCd <= 0) {
        this.damagePlayer(near.p, ZOMBIE.spitter.damage);
        z.attackCd = ZOMBIE.spitter.attackInterval;
        z.atk++;
      }
      return true;
    }
    return false;
  }

  /** 飛んでいる酸と、地面の酸だまり */
  private spits: { sx: number; sy: number; tx: number; ty: number; t: number; dur: number }[] = [];
  acid: { x: number; y: number; r: number; t: number }[] = [];
  private updateAcid(dt: number): void {
    for (const q of this.spits) {
      q.t -= dt;
      if (q.t > 0) continue;
      this.acid.push({ x: q.tx, y: q.ty, r: 46, t: 4.5 });
      this.events.push({ k: 'gas', x: q.tx, y: q.ty });
    }
    this.spits = this.spits.filter((q) => q.t > 0);
    for (const a of this.acid) a.t -= dt;
    this.acid = this.acid.filter((a) => a.t > 0);
    if (!this.acid.length) return;
    for (const p of this.players) {
      if (p.status !== 'alive' || (p.away || p.layer) || p.veh) continue;
      const inAcid = this.acid.some((a) => Math.hypot(p.x - a.x, p.y - a.y) < a.r + PLAYER.radius * 0.5);
      if (!inAcid) continue;
      p.tox = Math.min(100, (p.tox ?? 0) + 4 * dt);
      p.acidT = (p.acidT ?? 0) - dt;
      if (p.acidT <= 0) {
        p.acidT = 0.5;
        this.damagePlayer(p, 5);
        if (Math.random() < 0.3) this.pop(p, '酸で焼ける！ 離れろ', '#a8d060');
      }
    }
  }

  // ======================== ボス（巨像） ========================
  private bossPending = false;
  /** 無線を直した晩（ボスの夜） */
  private bossNightDay = 0;

  /** 巨像を群れの外側に出す。体力は人数に合わせる（1 人でも罠と壁で倒せるように） */
  /** 期限なしモードの進化：30・60・90 日で感染体が強くなる（0〜3） */
  evo(): number {
    if (this.runMode !== 'endless') return 0;
    return this.day >= 90 ? 3 : this.day >= 60 ? 2 : this.day >= 30 ? 1 : 0;
  }
  /** 節目の夜（30・60・90 日）に巣の女王を出す */
  private queenPending = false;
  /** 季節の大事件：熱波（その日まで）。空腹の減りが早い */
  heatUntil = 0;
  /** 巣の女王：巨像の体で、近くに這う者を産み続ける 2 体目のボス */
  spawnQueen(alive: SimPlayer[]): SimZombie | null {
    const z = this.spawnTitan(alive);
    if (!z) return null;
    z.qn = true;
    z.hp = z.maxHp = z.maxHp * 1.25;
    z.queenT = 4;
    this.events.push({ k: 'feed', cat: 'danger', t: '巣の女王が現れた — 近くに這う者を産み続ける。早く倒せ', c: '#c08af0', snd: 'alarm' });
    return z;
  }
  /** 期限なしモードの節目：前の日に予告、その朝に進化 */
  private milestoneMorning(): void {
    if (this.runMode !== 'endless') return;
    const next = [30, 60, 90].find((d) => d === this.day + 1);
    if (next) this.events.push({ k: 'feed', cat: 'danger', t: `明日は DAY ${next}：感染体が進化し、${next === 30 ? '巣の女王' : next === 60 ? '大移動と巣の女王' : '巨像と巣の女王'}が来る。拠点を固めろ`, c: '#c08af0', snd: 'alarm' });
    if ([30, 60, 90].includes(this.day)) {
      const lv = this.evo();
      this.events.push({ k: 'banner', t: `感染体が進化した（Lv${lv}）`, s: `体力 +${[0, 15, 30, 50][lv]}%・速さ +${[0, 5, 12, 20][lv]}% — 今夜は${this.day === 30 ? '巣の女王の夜' : this.day === 60 ? '大移動の夜' : '最終局面'}`, c: '#c08af0', snd: 'horde' });
    }
    // 季節の大事件：季節の 15 日目に熱波（3 日）
    if (this.day >= 30 && seasonDay(this.day) === 15 && !this.winter()) {
      this.heatUntil = this.day + 2;
      this.events.push({ k: 'banner', t: '熱波', s: '3 日のあいだ猛暑が続く — 空腹の減りが早く（×1.3）、雨水がたまらない', c: '#f0a040', snd: 'alarm' });
    }
  }
  spawnTitan(alive: SimPlayer[]): SimZombie | null {
    const p = alive[Math.floor(Math.random() * alive.length)];
    for (let t = 0; t < 30; t++) {
      const a = Math.random() * Math.PI * 2;
      const d = 700 + Math.random() * 250;
      const x = p.x + Math.cos(a) * d;
      const y = p.y + Math.sin(a) * d;
      if (this.world.solid(Math.floor(x / TILE), Math.floor(y / TILE)) || inBase(x, y)) continue;
      const z = this.spawnZombie('titan', x, y);
      const scale = [0.55, 0.8, 1][Math.min(3, this.players.filter((q) => !q.away).length) - 1] ?? 1;
      z.hp = z.maxHp = ZOMBIE.titan.hp * scale * this.hpMul();
      z.elite = false;
      z.keep = true;
      z.state = 'chase';
      z.stateT = 999;
      z.bossCd = 3;
      this.events.push({ k: 'feed', cat: 'danger', t: `巨像が現れた！（${directionName(x / TILE, y / TILE)}）`, c: '#e07a3a', snd: 'alarm' });
      return z;
    }
    return null;
  }

  /** 巨像の行動：突進（構え 0.9 秒 → 一直線に走り、壁を壊す）と地鳴り（構え 0.8 秒 → 周りを吹き飛ばす）。処理したら true */
  private updateTitan(z: SimZombie, dt: number, near: { p: SimPlayer; d: number } | null): boolean {
    if (z.qn && (z.queenT = (z.queenT ?? 4) - dt) <= 0) {
      z.queenT = 5;
      if (this.zombies.length < MAX_ZOMBIES - 4)
        for (const side of [-1, 1]) {
          const c = this.spawnZombie('crawler', z.x + side * 30, z.y + 20);
          c.keep = true;
          this.startChase(c);
          if (near) {
            c.targetX = near.p.x;
            c.targetY = near.p.y;
          }
        }
    }
    z.state = 'chase';
    z.stateT = 999;
    if (near) {
      z.targetX = near.p.x;
      z.targetY = near.p.y;
    }
    z.bossCd = (z.bossCd ?? 3) - dt;
    // 釘の罠：巨体の下にある罠すべてが深く刺さる（ボスは罠で削れる）
    const tx0 = Math.floor(z.x / TILE);
    const ty0 = Math.floor(z.y / TILE);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const o = this.world.objAt(tx0 + dx, ty0 + dy);
        if (!o || o.kind !== 'spike' || this.distToTile(z, o.tx, o.ty) > ZOMBIE.titan.radius * 0.7) continue;
        o.hp -= 12 * dt;
        if (Math.random() < dt * 4) this.changed.add(o.id);
        this.damageZombie(z, 110 * dt, -1, 0, 0, 0, true);
        if (o.hp <= 0) this.destroyObj(o);
      }
    if (z.dead) return true;
    // よろめき（突進で壁にぶつかった）：動けない
    if ((z.stunT ?? 0) > 0) {
      z.stunT! -= dt;
      z.tele = 0;
      return true;
    }
    // 予備動作
    if ((z.teleT ?? 0) > 0) {
      z.teleT! -= dt;
      if (z.tele === 1 && near) z.angle = Math.atan2(near.p.y - z.y, near.p.x - z.x);
      if (z.teleT! > 0) return true;
      if (z.tele === 1) {
        z.chargeT = 1.1;
        z.cdx = Math.cos(z.angle);
        z.cdy = Math.sin(z.angle);
        z.hitIds = [];
      } else this.titanSlam(z);
      z.tele = 0;
      return true;
    }
    // 突進中
    if ((z.chargeT ?? 0) > 0) {
      z.chargeT! -= dt;
      const sp = 560;
      const collided: { tx: number; ty: number }[] = [];
      const px = z.x;
      const py = z.y;
      moveCircle(z, z.cdx! * sp * dt, z.cdy! * sp * dt, TITAN_BODY, this.world, collided);
      // 建てた物・壊せる物は突き破る（地形の壁にぶつかったら、よろめく）
      for (const c of collided) {
        const o = this.world.objAt(c.tx, c.ty);
        if (o && BREAKABLE_KINDS.has(o.kind)) {
          o.hp -= 420;
          this.changed.add(o.id);
          this.events.push({ k: 'smash', x: (o.tx + 0.5) * TILE, y: (o.ty + 0.5) * TILE, kind: o.kind });
          if (o.hp <= 0) this.destroyObj(o);
        }
      }
      for (const q of this.players) {
        if (q.status !== 'alive' || (q.away || q.layer) || z.hitIds!.includes(q.id)) continue;
        if (Math.hypot(q.x - z.x, q.y - z.y) < ZOMBIE.titan.radius + PLAYER.radius + 4) {
          z.hitIds!.push(q.id);
          this.damagePlayer(q, 38);
          this.injure(q, 0.5, 0.3);
          moveCircle(q, z.cdx! * 90, z.cdy! * 90, PLAYER.radius, this.world);
        }
      }
      const moved = Math.hypot(z.x - px, z.y - py);
      if (moved < sp * dt * 0.3) {
        // 止められた：よろめいて隙ができる
        z.chargeT = 0;
        z.stunT = 2.2;
        z.bossCd = 4;
        this.events.push({ k: 'crash', x: z.x, y: z.y, hard: 1 });
        this.events.push({ k: 'feed', cat: 'info', t: '巨像がよろめいた！ 今が攻撃のチャンス', c: '#e0c060' });
      } else if (z.chargeT! <= 0) z.bossCd = 3.5;
      return true;
    }
    // 次の大技
    if (near && z.bossCd <= 0 && this.zActive(z)) {
      if (near.d < 135) {
        z.tele = 2;
        z.teleT = 0.8;
        return true;
      }
      if (near.d < 560 && this.world.lineWalkable(z.x, z.y, near.p.x, near.p.y)) {
        z.tele = 1;
        z.teleT = 0.9;
        return true;
      }
    }
    return false;
  }

  /** 地鳴り：周りの人を吹き飛ばし、建てた物にも響く */
  private titanSlam(z: SimZombie): void {
    this.events.push({ k: 'crash', x: z.x, y: z.y, hard: 1 });
    for (const q of this.players) {
      if (q.status !== 'alive' || (q.away || q.layer)) continue;
      const d = Math.hypot(q.x - z.x, q.y - z.y);
      if (d > 160) continue;
      this.damagePlayer(q, 34 * (1 - d / 240));
      const k = (160 - d) * 0.9;
      moveCircle(q, ((q.x - z.x) / (d || 1)) * k, ((q.y - z.y) / (d || 1)) * k, PLAYER.radius, this.world);
    }
    const tx0 = Math.floor(z.x / TILE);
    const ty0 = Math.floor(z.y / TILE);
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++) {
        const o = this.world.objAt(tx0 + dx, ty0 + dy);
        if (!o || !BUILD_KINDS.has(o.kind) || Math.hypot(dx, dy) > 3.2) continue;
        o.hp -= 90;
        this.changed.add(o.id);
        if (o.hp <= 0) this.destroyObj(o);
      }
    z.bossCd = 3.2;
  }

  // ======================== 脅威の段階（日数と救助の進み具合で難しくなる） ========================
  /** 0 = 1〜10 日・1 = 11〜20 日・2 = 21 日〜。救助を呼ぶと +1（無線の電波に寄ってくる） */
  threat(): number {
    const band = this.day <= 10 ? 0 : this.day <= 20 ? 1 : 2;
    return Math.min(3, band + (this.rescue.stage >= 3 ? 1 : 0));
  }
  /** 体力の倍率：段階ごとに少しずつ。30 日目でも 1 日目の 2 倍未満（弾を撃ち込むだけの作業にしない） */
  private hpMul(): number {
    return [1, 1.15, 1.3, 1.5][this.evo()] * [1, 1.2, 1.4, 1.6][this.threat()] * (1 + 0.02 * ((Math.max(1, this.day) - 1) % 10)) * (this.mods.has('tough') ? 1.4 : 1);
  }
  /** 出てくる種類：段階が上がるほど、危険な地区の顔ぶれに近づく */
  private boostTier(tier: number): number {
    const t = this.threat();
    const up = t >= 3 ? (Math.random() < 0.3 ? 2 : 1) : t >= 2 ? 1 : t >= 1 ? (Math.random() < 0.35 ? 1 : 0) : 0;
    return Math.max(1, Math.min(4, tier + up));
  }
  private lastThreat = 0;
  /** 段階が上がったら知らせる（朝・救助を呼んだとき） */
  private announceThreat(): void {
    const t = this.threat();
    if (t <= this.lastThreat) {
      this.lastThreat = t;
      return;
    }
    this.lastThreat = t;
    const msg = ['', '感染が広がった — 走る個体・大男が増え、群れも大きくなる', '感染が拠点の近くまで来た — 精鋭がどこにでも現れる', '無線の電波に感染体が集まってくる — 救助まで持ちこたえろ'][t];
    this.events.push({ k: 'feed', cat: 'danger', t: `脅威 Lv${t + 1}：${msg}`, c: '#e0583e', snd: 'alarm' });
  }

  private typeForTier(tier: number): ZombieType {
    tier = this.boostTier(tier);
    const r = Math.random();
    if (tier >= 4) return r < 0.45 ? 'soldier' : r < 0.7 ? 'brute' : r < 0.92 ? 'runner' : 'walker';
    if (tier >= 3) return r < 0.5 ? 'soldier' : r < 0.68 ? 'brute' : r < 0.88 ? 'runner' : 'walker';
    if (tier === 2) return r < 0.1 ? 'brute' : r < 0.32 ? 'runner' : r < 0.4 ? 'soldier' : 'walker';
    return r < 0.18 ? 'runner' : 'walker';
  }

  private spawnIn(loc: Location, minDist = 420): void {
    for (let t = 0; t < 20; t++) {
      const tx = loc.x + 1 + Math.floor(Math.random() * Math.max(1, loc.w - 2));
      const ty = loc.y + 1 + Math.floor(Math.random() * Math.max(1, loc.h - 2));
      if (this.world.solid(tx, ty)) continue;
      const x = (tx + 0.5) * TILE;
      const y = (ty + 0.5) * TILE;
      if (inBase(x, y) || this.players.some((p) => Math.hypot(p.x - x, p.y - y) < minDist)) continue;
      this.spawnZombie(this.typeAt(loc.tier, tx, ty), x, y);
      return;
    }
  }

  /** アクティブなチャンクのどこかの野外に1体 */
  private spawnOutdoor(minDist: number): void {
    const act: number[] = [];
    for (let i = 0; i < this.chunkActive.length; i++) if (this.chunkActive[i]) act.push(i);
    if (!act.length) return;
    const i = act[Math.floor(Math.random() * act.length)];
    if (this.regionCount(i) < REGION_MAX) this.spawnOutdoorIn(i, minDist);
  }

  private spawnOutdoorIn(chunk: number, minDist: number): void {
    const cx = chunk % CHUNKS_X;
    const cy = (chunk - cx) / CHUNKS_X;
    for (let t = 0; t < 25; t++) {
      const tx = cx * CHUNK + Math.floor(Math.random() * CHUNK);
      const ty = cy * CHUNK + Math.floor(Math.random() * CHUNK);
      if (tx < 1 || ty < 1 || tx >= MAP_W - 1 || ty >= MAP_H - 1) continue;
      if (this.world.solid(tx, ty) || this.world.buildingAt(tx, ty)) continue;
      const d = Math.hypot(tx - BASE_TX, ty - BASE_TY);
      if (d < 15) continue;
      const x = (tx + 0.5) * TILE;
      const y = (ty + 0.5) * TILE;
      if (this.players.some((p) => Math.hypot(p.x - x, p.y - y) < minDist)) continue;
      const deep = edgeDistance(tx, ty) < EDGE_BAND ? 1 : 0;
      const type = this.typeAt(Math.min(4, tierAtDistance(d) + deep), tx, ty);
      this.spawnZombie(type, x, y);
      // 群れ：住宅街・荒野では数体まとまってうろつく
      const dist = districtAt(this.world.districts, tx, ty);
      if (dist && Math.random() < DISTRICT_ZOMBIES[dist.kind].pack) {
        const n = 1 + Math.floor(Math.random() * 3);
        for (let k = 0; k < n && this.zombies.length < MAX_ZOMBIES; k++) {
          const px = x + (Math.random() - 0.5) * 120;
          const py = y + (Math.random() - 0.5) * 120;
          if (this.world.solid(Math.floor(px / TILE), Math.floor(py / TILE))) continue;
          const zz = this.spawnZombie(type === 'screamer' || type === 'bloater' ? 'walker' : type, px, py);
          zz.wanderA = this.zombies[this.zombies.length - 1 - (k + 1)]?.wanderA ?? zz.wanderA;
        }
      }
      return;
    }
  }


  /** 誰もいない場所には少しずつゾンビが戻ってくる。夜は野外の徘徊者が増える */
  private updateSpawning(dt: number): void {
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0 || this.zombies.length >= MAX_ZOMBIES) return;
    this.spawnTimer = 6;
    for (const loc of this.world.locations) {
      if (loc.kind === 'base') continue;
      const cx = (loc.x + loc.w / 2) * TILE;
      const cy = (loc.y + loc.h / 2) * TILE;
      if (!this.chunkActive[this.chunkOf(cx, cy)]) continue;
      if (this.players.some((p) => Math.hypot(p.x - cx, p.y - cy) < 900)) continue;
      const x0 = loc.x * TILE;
      const y0 = loc.y * TILE;
      const x1 = (loc.x + loc.w) * TILE;
      const y1 = (loc.y + loc.h) * TILE;
      const inside = this.zombies.filter((z) => z.x > x0 && z.y > y0 && z.x < x1 && z.y < y1).length;
      if (inside < this.locTarget(loc) * 0.7 && Math.random() < 0.35 && this.regionCount(this.chunkOf(cx, cy)) < REGION_MAX) this.spawnIn(loc);
    }
    const outdoor = this.zombies.filter((z) => this.zActive(z) && !this.world.buildingAt(Math.floor(z.x / TILE), Math.floor(z.y / TILE))).length;
    // アクティブな範囲の広さに比例（仲間と離れて探索していると、それぞれの周りに湧く）
    const per = (this.phase === 'night' ? 1.4 : 0.9) + Math.min(0.6, this.day * 0.03) + this.threat() * 0.2 + (this.weather === 'storm' ? 0.4 : 0);
    const want = Math.round(this.stats.active * per);
    if (outdoor < want) this.spawnOutdoor(650);
  }

  private spawnZombie(type: ZombieType, x: number, y: number, forceElite = false): SimZombie {
    if (type === 'walker' && this.mods.has('runners') && Math.random() < 0.5) type = 'runner';
    // 汚染地帯の個体は少し手強い
    const loc = locationAt(this.world.locations, Math.floor(x / TILE), Math.floor(y / TILE));
    const elite = loc?.hot ? 1.3 : 1;
    // 精鋭（ハクスラ）：まれに現れる手強い個体。倒すと良い戦利品を必ず落とす
    const tier = this.tierAt(Math.floor(x / TILE), Math.floor(y / TILE));
    const th = this.threat();
    const isElite = forceElite || (tier >= 2 || th >= 2) && type !== 'screamer' && type !== 'bloater' && Math.random() < 0.015 + tier * 0.008 + th * 0.008 + (this.phase === 'night' ? 0.01 : 0);
    const hp = ZOMBIE[type].hp * this.hpMul() * elite * (isElite ? 3.2 : 1);
    this.zombies.push({
      id: this.nextId++,
      type,
      x,
      y,
      angle: Math.random() * Math.PI * 2,
      hp,
      maxHp: hp,
      flash: 0,
      alert: 0,
      atk: 0,
      kx: 0,
      ky: 0,
      attackCd: 0,
      state: 'idle',
      stateT: 0,
      targetX: x,
      targetY: y,
      homeX: x,
      homeY: y,
      wanderA: Math.random() * Math.PI * 2,
      wanderT: Math.random() * 3,
      senseT: Math.random() * 0.3,
      speedMul: (0.85 + Math.random() * 0.3) * (isElite ? 1.15 : 1) * [1, 1.05, 1.12, 1.2][this.evo()],
      ...(isElite ? { elite: true, trait: (['dash', 'regen', 'split', 'armor'] as const)[Math.floor(Math.random() * 4)] } : {}),
      stuckT: 0,
      route: null,
      routeI: 0,
      keep: false,
      dead: false,
    });
    return this.zombies[this.zombies.length - 1];
  }

  /** 巡回する群れを出す：いくつかのロケーションを順に回る */
  private spawnPatrols(groups: number): void {
    // 巡回はアクティブな範囲（プレイヤーの周辺チャンク）のロケーション間で
    const locs = this.world.locations.filter((l) => l.kind !== 'base' && this.chunkActive[this.chunkOf((l.x + l.w / 2) * TILE, (l.y + l.h / 2) * TILE)]);
    for (let g = 0; g < groups && locs.length >= 2; g++) {
      const pts: { x: number; y: number }[] = [];
      const n = 2 + Math.floor(Math.random() * 2);
      for (let i = 0; i < n; i++) {
        const l = locs[Math.floor(Math.random() * locs.length)];
        // 建物の出入口付近（外周の少し外）を通る
        pts.push({ x: (l.x + l.w / 2) * TILE + (Math.random() - 0.5) * 80, y: (l.y + l.h + 1.5) * TILE });
      }
      const start = pts[0];
      if (this.players.some((p) => Math.hypot(p.x - start.x, p.y - start.y) < 600) || inBase(start.x, start.y)) continue;
      const tier = Math.max(...locs.map((l) => l.tier)) >= 3 && Math.random() < 0.4 ? 3 : 2;
      const size = 3 + Math.floor(Math.random() * 3);
      for (let i = 0; i < size; i++) {
        const z = this.spawnZombie(this.typeForTier(tier), start.x + (Math.random() - 0.5) * 70, start.y + (Math.random() - 0.5) * 70);
        moveCircle(z, 0, 0, ZOMBIE[z.type].radius, this.world);
        z.route = pts.map((p) => ({ x: p.x + (Math.random() - 0.5) * 50, y: p.y + (Math.random() - 0.5) * 50 }));
      }
    }
  }

  // ======================== 天候 ========================

  /** 天候による倍率（切り替わり中は wx でなめらかに補間） */
  private weatherMul(k: 'sight' | 'noise'): number {
    return 1 + (WEATHER_FX[this.weather][k] - 1) * this.wx;
  }

  /** 朝と夕方に天候が変わる */
  private rollWeather(): void {
    const r = Math.random();
    const next: Weather = r < 0.45 ? 'clear' : r < 0.65 ? 'fog' : r < 0.87 ? 'rain' : 'storm';
    this.setWeather(next, false);
  }

  private setWeather(w: Weather, instant: boolean): void {
    if (w === this.weather && w === this.nextWeather) return;
    this.nextWeather = w;
    if (instant) {
      this.weather = w;
      this.wx = w === 'clear' ? 0 : 1;
    }
    if (w !== 'clear') this.events.push({ k: 'feed', cat: 'info', t: `天候：${WEATHER_FX[w].name} — ${WEATHER_FX[w].desc}`, c: '#aab8c8' });
    else if (this.weather !== 'clear') this.events.push({ k: 'feed', cat: 'info', t: '天候：晴れてきた', c: '#aab8c8' });
  }

  private updateWeather(dt: number): void {
    if (this.nextWeather !== this.weather) {
      // いったん弱まってから次の天候へ
      this.wx = Math.max(0, this.wx - dt / 8);
      if (this.wx <= 0) this.weather = this.nextWeather;
    } else if (this.weather !== 'clear') this.wx = Math.min(1, this.wx + dt / 8);
  }

  // ======================== 補給物資（空中投下） ========================

  private dropPos(): { x: number; y: number } | null {
    if (this.dropObj === null) return null;
    const o = this.world.objects.get(this.dropObj);
    return o ? { x: (o.tx + 0.5) * TILE, y: (o.ty + 0.5) * TILE } : null;
  }

  /** 昼のどこかで、拠点から遠い野外に補給物資が落ちてくる（感染兵士が群がる） */
  private updateAirdrop(): void {
    if (this.dropAt < 0 || this.phase !== 'day' || this.cycleT < this.dropAt) return;
    this.dropAt = -1;
    if (this.dropObj !== null && this.world.objects.has(this.dropObj)) return;
    const alive = this.players.filter((p) => p.status === 'alive');
    for (let t = 0; t < 300 && alive.length; t++) {
      // 誰かから 30〜60 タイルほど離れた、拠点から遠めの野外（外縁の汚染帯は避ける）
      const who = alive[Math.floor(Math.random() * alive.length)];
      const a = Math.random() * Math.PI * 2;
      const r = 30 + Math.random() * 30;
      const tx = Math.floor(who.x / TILE + Math.cos(a) * r);
      const ty = Math.floor(who.y / TILE + Math.sin(a) * r);
      if (tx < 3 || ty < 3 || tx >= MAP_W - 3 || ty >= MAP_H - 3 || edgeDistance(tx, ty) < EDGE_BAND) continue;
      if (Math.hypot(tx - BASE_TX, ty - BASE_TY) < 30) continue;
      if (this.world.solid(tx, ty) || this.world.objAt(tx, ty) || this.world.buildingAt(tx, ty)) continue;
      const x = (tx + 0.5) * TILE;
      const y = (ty + 0.5) * TILE;
      if (this.players.some((p) => Math.hypot(p.x - x, p.y - y) < 500)) continue;
      const o: SimObj = { id: this.nextObjId++, kind: 'drop', tx, ty, hp: 1, maxHp: 1, ready: 1, regrowT: 0 };
      this.world.setObj(o);
      this.changed.add(o.id);
      this.dropObj = o.id;
      const guards = 3 + Math.floor(Math.random() * 3) + Math.min(3, Math.floor(this.day / 3));
      for (let i = 0; i < guards; i++) {
        const a = (i / guards) * Math.PI * 2;
        const z = this.spawnZombie(Math.random() < 0.6 ? 'soldier' : Math.random() < 0.5 ? 'brute' : 'runner', x + Math.cos(a) * 90, y + Math.sin(a) * 90);
        moveCircle(z, 0, 0, ZOMBIE[z.type].radius, this.world);
        z.keep = true;
        z.homeX = x;
        z.homeY = y;
      }
      this.events.push({ k: 'banner', t: '補給物資が投下された', s: '赤い発煙筒の場所へ。レア物資と、それを狙う感染兵士がいる', c: '#e0b070', snd: 'alarm' });
      this.events.push({ k: 'feed', cat: 'loot', t: '補給物資が投下された（地図に赤く表示）', c: '#e0b070' });
      return;
    }
  }

  // ======================== 拠点設備 ========================

  /** 朝の収納箱の中身（補給所・医務室のレベルで増える） */
  private morningSupplies(o: SimObj): (Slot | null)[] {
    const c = this.rollLoot(o);
    const sup = this.base.supply;
    if (sup >= 1) {
      addItem(c, 'can', 1 + Math.floor(Math.random() * 2));
      addItem(c, Math.random() < 0.5 ? 'ammo9' : 'ammo762', 10 + Math.floor(Math.random() * 10));
    }
    if (sup >= 2) {
      addItem(c, 'gunpowder', 2);
      if (Math.random() < 0.5) addItem(c, 'parts', 1);
      if (Math.random() < 0.4) addItem(c, 'mre', 1);
    }
    if (this.base.med >= 1) addItem(c, 'bandage', 2);
    if (this.base.med >= 2) addItem(c, 'medkit', 1);
    // 菜園の収穫
    if (this.base.garden >= 1 && !this.winter()) {
      const g2 = this.base.garden >= 2;
      if ((this.base.crop ?? 0) === 1) {
        addItem(c, 'herbs', g2 ? 5 : 3);
        if (g2 || Math.random() < 0.4) addItem(c, 'chem', 1);
      } else if ((this.base.crop ?? 0) === 2) addItem(c, 'cloth', g2 ? 7 : 4);
      else {
        addItem(c, 'can', g2 ? 4 : 2);
        addItem(c, 'herbs', g2 ? 2 : 1);
        if (g2) addItem(c, 'mre', 1);
      }
    }
    // 鶏小屋：冬は半分
    if (this.base.coop >= 1) {
      const w = this.winter() ? 0.5 : 1;
      addItem(c, 'can', Math.max(1, Math.round((this.base.coop >= 2 ? 3 : 2) * w)));
      if (this.base.coop >= 2) addItem(c, 'cloth', 1);
    }
    // 浄水器：Lv1 は冬に凍る
    if (this.base.water >= 2) {
      addItem(c, 'water', 5);
      addItem(c, 'tea', 1);
    } else if (this.base.water >= 1 && !this.winter()) addItem(c, 'water', 3);
    // 拠点の生存者：毎朝それぞれの役割で物を作ってくれる
    this.survivors.forEach((r, i) => {
      // 士気と「働き者」で量が変わる
      const mul = moraleMul(this.morale) * (this.people[i]?.trait === 'worker' ? 1.3 : 1);
      const q = (n: number) => Math.max(1, Math.round(n * mul));
      if (r === 'cook') addItem(c, 'can', q(2));
      else if (r === 'gunsmith') addItem(c, Math.random() < 0.5 ? 'ammo9' : 'ammo762', q(15));
      else if (r === 'nurse') {
        addItem(c, 'bandage', q(2));
        if (Math.random() < 0.35 * mul) addItem(c, 'medkit', 1);
      } else if (r === 'scav') {
        addItem(c, 'scrap', q(4));
        addItem(c, 'cloth', q(2));
      }
    });
    // 大群の夜を越えた褒美
    if (this.hordeReward) {
      addItem(c, 'ammo9', 20);
      addItem(c, 'ammo762', 15);
      addItem(c, 'medkit', 1);
      addItem(c, 'mre', 1);
    }
    return c;
  }

  private resizeStorage(): void {
    const sz = STORAGE_SIZES[Math.min(STORAGE_SIZES.length - 1, this.base.storage)];
    while (this.storage.shared.length < sz.shared) this.storage.shared.push(null);
    for (const k of Object.keys(this.storage.personal)) {
      const b = this.storage.personal[Number(k)];
      while (b.length < sz.personal) b.push(null);
    }
  }

  // ======================== ゾンビAI ========================

  /** 視覚：向いている方向の視野・距離・昼夜・懐中電灯の光で判定 */
  private canSee(z: SimZombie, p: SimPlayer): boolean {
    const dx = p.x - z.x;
    const dy = p.y - z.y;
    const d = Math.hypot(dx, dy);
    if (d < 56) return true; // すぐそばなら気配で気づく
    const night = this.phase === 'night';
    let range = (night ? 170 : 320) * this.weatherMul('sight');
    // 夜は懐中電灯の光が目立つ：プレイヤーの光の円錐の中にいると遠くからでも気づく
    if (night && d < 520 && Math.abs(angleDiff(p.aim, Math.atan2(-dy, -dx))) < 0.45) range = 520;
    if (d > range) return false;
    const fov = z.state === 'chase' || z.state === 'search' ? Math.PI : Math.PI * 0.4;
    if (Math.abs(angleDiff(z.angle, Math.atan2(dy, dx))) > fov) return false;
    return this.world.lineClear(z.x, z.y, p.x, p.y);
  }

  /** 拠点の中で、いまゾンビから守られているか（大群の夜は守られない） */
  private safeIn(x: number, y: number): boolean {
    return !this.hordeNight && inBase(x, y);
  }

  /** 大群：各プレイヤーの周り（画面の外）から一斉に押し寄せる */
  private spawnHordeWave(): void {
    const alive = this.players.filter((p) => p.status === 'alive' && !(p.away || p.layer));
    if (!alive.length) return;
    if (this.bossPending) {
      this.bossPending = false;
      this.spawnTitan(alive);
    }
    if (this.queenPending) {
      this.queenPending = false;
      this.spawnQueen(alive);
    }
    const total = Math.min(56, 10 + Math.min(19, this.day) * 2 + this.threat() * 4);
    for (const p of alive) {
      const n = Math.ceil(total / alive.length);
      for (let k = 0; k < n && this.zombies.length < MAX_ZOMBIES; k++) {
        for (let t = 0; t < 12; t++) {
          const a = Math.random() * Math.PI * 2;
          const d = 650 + Math.random() * 350;
          const x = p.x + Math.cos(a) * d;
          const y = p.y + Math.sin(a) * d;
          const tx = Math.floor(x / TILE);
          const ty = Math.floor(y / TILE);
          if (this.world.solid(tx, ty) || inBase(x, y)) continue;
          const tier = Math.min(4, tierAtDistance(Math.hypot(tx - BASE_TX, ty - BASE_TY)) + 1);
          const z = this.spawnZombie(this.typeAt(tier, tx, ty), x, y);
          z.keep = true;
          z.state = 'chase';
          z.stateT = 40;
          z.targetX = p.x;
          z.targetY = p.y;
          break;
        }
      }
    }
    this.flowTimer = 0;
  }

  private nearestAlive(x: number, y: number): { p: SimPlayer; d: number } | null {
    let best: SimPlayer | null = null;
    let bd = Infinity;
    for (const p of this.players) {
      if (p.status !== 'alive' || (p.away || p.layer)) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best ? { p: best, d: bd } : null;
  }

  private updateZombie(z: SimZombie, dt: number): void {
    const st = ZOMBIE[z.type];
    const night = this.phase === 'night';
    z.flash = Math.max(0, z.flash - dt);
    z.attackCd = Math.max(0, z.attackCd - dt);
    z.stateT -= dt;

    // ---- 知覚（0.2秒ごと） ----
    z.senseT -= dt;
    if (z.senseT <= 0) {
      z.senseT = 0.2;
      if (this.tracks.length && Math.random() < 0.25) this.followTracks(z);
      for (const p of this.players) {
        if (p.status !== 'alive' || (p.away || p.layer) || this.safeIn(p.x, p.y)) continue;
        if (this.canSee(z, p)) {
          this.startChase(z);
          z.targetX = p.x;
          z.targetY = p.y;
          break;
        }
      }
    }
    // 状態の遷移
    if (z.state === 'chase' && z.stateT <= 0) {
      z.state = 'search';
      z.stateT = 7;
    } else if ((z.state === 'investigate' || z.state === 'search') && z.stateT <= 0) {
      z.state = 'idle';
      z.homeX = z.x;
      z.homeY = z.y;
    }

    const near = this.nearestAlive(z.x, z.y);
    if (z.type === 'titan' && this.updateTitan(z, dt, near)) return;
    if (z.type === 'crawler' && this.updateCrawler(z, dt, near)) return;
    if (z.type === 'spitter' && this.updateSpitter(z, dt, near)) return;
    if (z.trait) this.updateTrait(z, dt, near);
    if ((z.teleT ?? 0) > 0 && z.tele === 5) return;
    let speed = (night ? st.nightSpeed * (this.mods.has('dark') ? 1.15 : 1) : st.daySpeed) * z.speedMul * this.world.speedAt(Math.floor(z.x / TILE), Math.floor(z.y / TILE));
    let dx = 0;
    let dy = 0;
    let wantAttack: SimObj | null = null;

    if (z.state === 'chase' && near) {
      if (near.d < 260 && this.world.lineClear(z.x, z.y, near.p.x, near.p.y) && this.world.lineWalkable(z.x, z.y, near.p.x, near.p.y)) {
        dx = (near.p.x - z.x) / (near.d || 1);
        dy = (near.p.y - z.y) / (near.d || 1);
        z.stateT = Math.max(z.stateT, 3);
        z.targetX = near.p.x;
        z.targetY = near.p.y;
      } else {
        const step = this.flowStep(z);
        if (step) {
          dx = step.dx;
          dy = step.dy;
          wantAttack = step.obstacle;
        } else {
          const l = Math.hypot(z.targetX - z.x, z.targetY - z.y) || 1;
          dx = (z.targetX - z.x) / l;
          dy = (z.targetY - z.y) / l;
        }
      }
    } else if (z.state === 'investigate' || z.state === 'search') {
      const l = Math.hypot(z.targetX - z.x, z.targetY - z.y);
      if (l < 30) {
        // 着いたらあたりを見回す
        z.wanderT -= dt;
        if (z.wanderT <= 0) {
          z.wanderT = 1 + Math.random() * 1.5;
          z.wanderA = Math.random() * Math.PI * 2;
        }
        dx = Math.cos(z.wanderA) * 0.4;
        dy = Math.sin(z.wanderA) * 0.4;
      } else {
        dx = (z.targetX - z.x) / l;
        dy = (z.targetY - z.y) / l;
      }
      speed *= 0.7;
    } else if (z.route) {
      // 巡回：ロケーションの間を群れで歩く
      const wp = z.route[z.routeI];
      const l = Math.hypot(wp.x - z.x, wp.y - z.y);
      if (l < 40) z.routeI = (z.routeI + 1) % z.route.length;
      dx = (wp.x - z.x) / (l || 1);
      dy = (wp.y - z.y) / (l || 1);
      speed *= night ? 0.55 : 0.42;
    } else {
      // 徘徊（住処の近くをうろつく）
      z.wanderT -= dt;
      if (z.wanderT <= 0) {
        z.wanderT = 2 + Math.random() * 4;
        const back = Math.hypot(z.homeX - z.x, z.homeY - z.y) > 200;
        z.wanderA = back ? Math.atan2(z.homeY - z.y, z.homeX - z.x) : Math.random() < 0.4 ? NaN : Math.random() * Math.PI * 2;
      }
      if (!Number.isNaN(z.wanderA)) {
        dx = Math.cos(z.wanderA);
        dy = Math.sin(z.wanderA);
      }
      speed *= night ? 0.45 : 0.32;
    }

    if (dx || dy) z.angle = Math.atan2(dy, dx);
    // 投光器の光の中：目がくらんで遅く、ときどき獲物を見失う（巨像は平気）
    if (this.lit.length && z.type !== 'titan' && this.inLight(z.x, z.y)) {
      speed *= 0.5;
      if (z.state === 'chase' && Math.random() < dt * 0.35) {
        z.state = 'search';
        z.stateT = 2.5;
        z.targetX = z.x + (Math.random() - 0.5) * 300;
        z.targetY = z.y + (Math.random() - 0.5) * 300;
      }
    }
    const decay = Math.exp(-6 * dt);
    z.kx *= decay;
    z.ky *= decay;
    const px = z.x;
    const py = z.y;
    const collided: { tx: number; ty: number }[] = [];
    // 釘の罠：踏むと大きなダメージと足止め。罠は使うほど傷む
    const trap = this.world.objAt(Math.floor(z.x / TILE), Math.floor(z.y / TILE));
    if (trap && trap.kind === 'spike') {
      speed *= 0.4;
      trap.hp -= 9 * dt;
      if (Math.random() < dt * 4) this.changed.add(trap.id);
      if (z.type !== 'titan') this.damageZombie(z, 60 * dt, -1, 0, 0, 0, true);
      if (trap.hp <= 0) this.destroyObj(trap);
      if (z.dead) return;
    }
    moveCircle(z, (dx * speed + z.kx) * dt, (dy * speed + z.ky) * dt, z.type === 'titan' ? TITAN_BODY : st.radius, this.world, collided);
    // 拠点（安全地帯）には入れない（大群の夜は除く）
    if (this.safeIn(z.x, z.y)) {
      z.x = px;
      z.y = py;
      if (z.state !== 'chase') {
        z.wanderA = Math.atan2(z.y - (SAFEHOUSE.y + SAFEHOUSE.h / 2) * TILE, z.x - (SAFEHOUSE.x + SAFEHOUSE.w / 2) * TILE);
        z.state = 'idle';
      }
    }
    // 引っかかったら向きを変える
    if ((dx || dy) && Math.hypot(z.x - px, z.y - py) < speed * dt * 0.2) {
      z.stuckT += dt;
      if (z.stuckT > 1.2 && z.state !== 'chase') {
        z.stuckT = 0;
        z.wanderA = Math.random() * Math.PI * 2;
        if (z.state === 'investigate') z.stateT = Math.min(z.stateT, 1.5);
      }
    } else z.stuckT = 0;

    if (z.attackCd > 0) return;
    if (near && near.d < st.radius + PLAYER.radius + 6) {
      this.damagePlayer(near.p, st.damage * (z.elite ? 1.4 : 1));
      this.bite(near.p, z);
      this.injure(near.p, z.type === 'brute' ? 0.35 : 0, st.damage >= 10 ? 0.2 : 0.08);
      z.attackCd = st.attackInterval;
      z.atk++;
      this.startChase(z);
      return;
    }
    if (z.state !== 'chase' && z.state !== 'investigate') return;
    let target: SimObj | null = null;
    if (wantAttack && this.distToTile(z, wantAttack.tx, wantAttack.ty) < st.radius + 8) target = wantAttack;
    if (!target) {
      for (const c of collided) {
        const o = this.world.objAt(c.tx, c.ty);
        if (o && BREAKABLE_KINDS.has(o.kind) && objIsSolid(o)) {
          target = o;
          break;
        }
      }
    }
    if (target) {
      const built = BUILD_KINDS.has(target.kind);
      target.hp -= st.wallDamage * (built ? BUILD_DAMAGE_MUL : 1) * (this.lit.length && this.inLight(z.x, z.y) ? 0.6 : 1);
      // 拠点のバリケードが攻撃されている：仲間に知らせる（修理・迎撃の合図）
      if (built && this.time - this.barricadeWarnT > 10) {
        this.barricadeWarnT = this.time;
        const dir = directionName(target.tx, target.ty);
        this.events.push({ k: 'feed', cat: 'danger', t: `拠点の${dir}側のバリケードが攻撃されている！（残り ${Math.round((Math.max(0, target.hp) / target.maxHp) * 100)}%）[F] で修理`, c: '#e0583e' });
      }
      this.changed.add(target.id);
      z.attackCd = st.attackInterval;
      z.atk++;
      z.angle = Math.atan2((target.ty + 0.5) * TILE - z.y, (target.tx + 0.5) * TILE - z.x);
      const cx = (target.tx + 0.5) * TILE;
      const cy = (target.ty + 0.5) * TILE;
      this.events.push({ k: 'smash', x: cx, y: cy, kind: target.kind });
      if (target.hp <= 0) this.destroyObj(target);
    }
  }

  private distToTile(z: { x: number; y: number }, tx: number, ty: number): number {
    const cx = Math.max(tx * TILE, Math.min(z.x, tx * TILE + TILE));
    const cy = Math.max(ty * TILE, Math.min(z.y, ty * TILE + TILE));
    return Math.hypot(z.x - cx, z.y - cy);
  }

  private flowStep(z: SimZombie): { dx: number; dy: number; obstacle: SimObj | null } | null {
    const tx = Math.floor(z.x / TILE);
    const ty = Math.floor(z.y / TILE);
    let best = this.flow[ty * MAP_W + tx];
    let bx = -1;
    let by = -1;
    for (const [dx, dy] of NEIGHBORS) {
      const nx = tx + dx;
      const ny = ty + dy;
      if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
      if (dx && dy && (this.world.solid(tx + dx, ty) || this.world.solid(tx, ty + dy))) continue;
      const v = this.flow[ny * MAP_W + nx];
      if (v < best) {
        best = v;
        bx = nx;
        by = ny;
      }
    }
    if (bx < 0 || !Number.isFinite(best)) return null;
    const cx = (bx + 0.5) * TILE;
    const cy = (by + 0.5) * TILE;
    const d = Math.hypot(cx - z.x, cy - z.y) || 1;
    const o = this.world.objAt(bx, by);
    return { dx: (cx - z.x) / d, dy: (cy - z.y) / d, obstacle: o && BREAKABLE_KINDS.has(o.kind) && objIsSolid(o) ? o : null };
  }

  private separateZombies(): void {
    const zs = this.zombies;
    for (let i = 0; i < zs.length; i++) {
      const a = zs[i];
      const ra = ZOMBIE[a.type].radius;
      for (let j = i + 1; j < zs.length; j++) {
        const b = zs[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        if (Math.abs(dx) > 50 || Math.abs(dy) > 50) continue;
        const min = ra + ZOMBIE[b.type].radius;
        const d2 = dx * dx + dy * dy;
        if (d2 < min * min && d2 > 1e-4) {
          const d = Math.sqrt(d2);
          const push = (min - d) * 0.5;
          a.x -= (dx / d) * push;
          a.y -= (dy / d) * push;
          b.x += (dx / d) * push;
          b.y += (dy / d) * push;
        }
      }
      moveCircle(a, 0, 0, ra, this.world);
    }
  }

  private damageZombie(z: SimZombie, dmg: number, owner: number, dirX: number, dirY: number, knock: number, ap = true): void {
    if (z.dead) return;
    // 巨像はよろめいている間、大きく傷つく（壁にぶつけさせる意味）
    if (z.type === 'titan' && (z.stunT ?? 0) > 0) dmg *= 1.5;
    // 巨像は弾で押し戻されない（撃ち続けるだけで近寄らせない、を防ぐ）
    if (z.type === 'titan') knock *= 0.1;
    // 装甲：通常弾は軽減される（徹甲弾・近接は無視）
    // 重装の精鋭：通常弾はほとんど通らない（徹甲弾・近接・爆発で）
    const armor = z.trait === 'armor' ? Math.max(ZOMBIE[z.type].armor, 0.7) : ZOMBIE[z.type].armor;
    z.hurtT = this.time;
    if (!ap && armor > 0) {
      dmg *= 1 - armor;
      this.events.push({ k: 'ricochet', x: z.x, y: z.y });
    }
    z.hp -= dmg;
    z.flash = 0.08;
    const l = Math.hypot(dirX, dirY) || 1;
    const resist = z.type === 'brute' ? 0.25 : z.type === 'soldier' ? 0.6 : z.type === 'bloater' ? 0.5 : 1;
    z.kx += (dirX / l) * knock * resist;
    z.ky += (dirY / l) * knock * resist;
    const shooter = this.players.find((p) => p.id === owner);
    if (shooter) {
      z.targetX = shooter.x;
      z.targetY = shooter.y;
    }
    this.startChase(z);
    this.events.push({ k: 'dmg', x: z.x, y: z.y - ZOMBIE[z.type].radius, v: Math.round(dmg), p: false });
    if (z.hp <= 0) this.killZombie(z, owner, dirX / l, dirY / l);
  }

  private killZombie(z: SimZombie, owner: number, dx = 0, dy = 0): void {
    z.dead = true;
    // 分裂の精鋭：倒すと 2 体の走る者に分かれる（まとめて撃てる位置で倒す）
    if (z.trait === 'split') {
      for (const side of [-1, 1]) {
        const c = this.spawnZombie('runner', z.x + side * 14, z.y - side * 10);
        c.elite = false;
        delete c.trait;
        c.hp = c.maxHp = c.maxHp * 0.8;
        c.keep = z.keep;
        this.startChase(c);
        c.targetX = z.targetX;
        c.targetY = z.targetY;
      }
    }
    const killer = this.players.find((p) => p.id === owner);
    // 治療薬の検体：精鋭は必ず、酸を吐く者はときどき（研究施設を知ってから）
    if (this.cure.lab && !this.cure.made && (z.elite || (z.type === 'spitter' && Math.random() < 0.25) || z.type === 'titan')) {
      const bag = this.groundBag(z.x, z.y);
      const c = bag && this.contents.get(bag.id);
      if (c) addItem(c, 'sample', z.type === 'titan' ? 2 : 1);
    }
    if (this.world.zones.length) {
      const nz = zoneAt(this.world.zones, Math.floor(z.x / TILE), Math.floor(z.y / TILE), 'nest');
      if (nz) nz.kills = (nz.kills ?? 0) + 1;
    }
    if (z.rd) {
      this.repAdd('r', -2);
      if (Math.random() < 0.5) {
        const bag = this.groundBag(z.x, z.y);
        const c = bag && this.contents.get(bag.id);
        if (c) addItem(c, Math.random() < 0.5 ? 'valuables' : Math.random() < 0.5 ? 'ammo9' : 'ammo762', Math.random() < 0.5 ? 1 : 12);
      }
    } else this.codex('enemy', z.type);
    if (z.elite && z.trait) {
      this.codex('enemy', `tr-${z.trait}`);
      this.run.elites++;
      this.run.traits[z.trait] = (this.run.traits[z.trait] ?? 0) + 1;
    }
    if (killer) {
      this.dayLog.kills++;
      this.run.kills++;
      this.run.byType[z.type] = (this.run.byType[z.type] ?? 0) + 1;
      if (killer.tool === Tool.Melee) this.run.meleeKills++;
      killer.kills++;
      const xp = z.type === 'brute' ? 12 : z.type === 'soldier' ? 9 : z.type === 'bloater' || z.type === 'spitter' ? 7 : z.type === 'crawler' ? 5 : z.type === 'runner' || z.type === 'screamer' ? 4 : 3;
      this.gainXp(killer, killer.tool === Tool.Melee ? 1 : 2, xp);
    }
    this.events.push({ k: 'kill', x: z.x, y: z.y, r: ZOMBIE[z.type].radius, o: owner, t: z.type, id: z.id, a: z.angle, dx: r2(dx), dy: r2(dy) });
    // 膨張体：破裂して毒ガス。近くにいると汚染度が一気に上がる（離れて倒すのが鉄則）
    if (z.type === 'bloater') {
      this.events.push({ k: 'gas', x: z.x, y: z.y });
      for (const p of this.players) {
        if (p.status !== 'alive') continue;
        const d = Math.hypot(p.x - z.x, p.y - z.y);
        if (d > 150) continue;
        p.tox = Math.min(100, p.tox + 32 * (1 - d / 220));
        this.damagePlayer(p, 10 * (1 - d / 200));
        this.pop(p, '毒ガス！ 汚染度上昇', '#b8d070');
      }
      for (const o of this.zombies) if (!o.dead && o !== z && Math.hypot(o.x - z.x, o.y - z.y) < 120) this.damageZombie(o, 25, -1, o.x - z.x, o.y - z.y, 120, true);
    }
    // 巨像：伝説の武器・強化キット・巨像の心臓を必ず落とす。全員に経験値
    if (z.type === 'titan') {
      const bag = this.groundBag(z.x, z.y);
      if (bag) {
        const c = this.contents.get(bag.id)!;
        const pool: WeaponId[] = ['rifle', 'dmr', 'shotgun', 'hunting'];
        const wid = pool[Math.floor(Math.random() * pool.length)];
        addItem(c, wid, 1, { mag: 0, ...rollQuality(4) });
        addItem(c, ammoOf(wid), 30);
        addItem(c, 'upkit', 2);
        addItem(c, 'bheart', 1);
      }
      for (const q of this.players) if (q.status === 'alive') this.gainXp(q, 2, 60);
      this.titansKilled++;
      this.codex('enemy', 'titan');
      this.events.push({ k: 'banner', t: '巨像を倒した！', s: '伝説の武器と「巨像の心臓」が落ちた', c: '#f0c040', snd: 'clear' });
    } else if (z.elite) {
      const bag = this.groundBag(z.x, z.y);
      if (bag) {
        const c = this.contents.get(bag.id)!;
        const pool: WeaponId[] = ['smg', 'rifle', 'shotgun', 'hunting', 'dmr'];
        const wid = pool[Math.floor(Math.random() * pool.length)];
        const q = Math.random() < 0.18 ? 4 : Math.random() < 0.5 ? 3 : 2;
        addItem(c, wid, 1, { mag: 0, ...rollQuality(q) });
        if (Math.random() < 0.5) addItem(c, ATTACHMENTS[Math.floor(Math.random() * ATTACHMENTS.length)], 1);
        if (Math.random() < 0.25) addItem(c, Math.random() < 0.5 ? 'pack3' : 'upkit', 1);
        addItem(c, ammoOf(wid), 12 + Math.floor(Math.random() * 20));
      }
      this.events.push({ k: 'feed', cat: 'loot', t: `精鋭を倒した！ ${QUALITY[3].name}級の戦利品が落ちた`, c: '#c08af0', snd: 'level' });
    } else if (Math.random() < 0.05) {
      // ふつうのゾンビも、たまに持ち物を落とす
      const bag = this.groundBag(z.x, z.y);
      if (bag) addItem(this.contents.get(bag.id)!, (['ammo9', 'can', 'bandage', 'cloth', 'scrap'] as ItemId[])[Math.floor(Math.random() * 5)], Math.random() < 0.5 ? 1 : 2);
    }
    // 感染兵士は装備を落とすことがある
    if (z.type === 'soldier' && Math.random() < 0.45) {
      const bag = this.groundBag(z.x, z.y);
      if (bag) {
        const c = this.contents.get(bag.id)!;
        addItem(c, Math.random() < 0.6 ? 'ammo762' : 'ammo9', 6 + Math.floor(Math.random() * 12));
        if (Math.random() < 0.25) addItem(c, 'bandage', 1);
        if (Math.random() < 0.08) addItem(c, ATTACHMENTS[Math.floor(Math.random() * ATTACHMENTS.length)], 1);
      }
    }
  }

  // ======================== 弾 ========================

  private updateBullets(dt: number): void {
    for (const b of this.bullets) {
      if (b.dead) continue;
      for (let s = 0; s < 3 && !b.dead; s++) {
        b.x += (b.vx * dt) / 3;
        b.y += (b.vy * dt) / 3;
        if (b.x < 0 || b.y < 0 || b.x > WORLD_W || b.y > WORLD_H) {
          b.dead = true;
          break;
        }
        const BW = b.layer === 1 ? this.under : b.layer === 2 ? this.upper : this.world;
        if (BW.blocksBullet(Math.floor(b.x / TILE), Math.floor(b.y / TILE))) {
          b.dead = true;
          // ドラム缶は撃つと爆発する
          const ob = b.layer ? undefined : this.world.objAt(Math.floor(b.x / TILE), Math.floor(b.y / TILE));
          if (ob && ob.kind === 'barrel') {
            this.destroyObj(ob);
            break;
          }
          this.events.push({ k: 'wall', x: b.x - b.vx * 0.005, y: b.y - b.vy * 0.005, o: b.owner });
          break;
        }
        if (b.layer) continue;
        for (const z of this.zombies) {
          if (z.dead || b.hit.includes(z.id)) continue;
          const r = ZOMBIE[z.type].radius + 3;
          if ((z.x - b.x) ** 2 + (z.y - b.y) ** 2 < r * r) {
            b.hit.push(z.id);
            this.events.push({ k: 'hit', x: b.x, y: b.y, o: b.owner, a: Math.atan2(b.vy, b.vx) });
            const shooter = this.players.find((q) => q.id === b.owner);
            const crit = shooter && hasPerk(shooter.xp, 'crit') && Math.random() < 0.1;
            const sneakShot = shooter?.job === 'hunter' && z.state !== 'chase' ? 1.5 : 1;
            this.damageZombie(z, b.dmg * (crit ? 2 : 1) * sneakShot, b.owner, b.vx, b.vy, b.knock, b.ap);
            // 貫通：威力を落としながら次の敵へ
            if (b.pierce > 0) {
              b.pierce--;
              b.dmg *= 0.75;
            } else b.dead = true;
            break;
          }
        }
      }
      b.life -= dt;
      if (b.life <= 0) b.dead = true;
    }
  }

  private destroyObj(o: SimObj): void {
    if (!this.world.objects.has(o.id)) return;
    this.world.removeObj(o.id);
    this.contents.delete(o.id);
    this.changed.delete(o.id);
    this.removed.push(o.id);
    this.events.push({ k: 'break', x: (o.tx + 0.5) * TILE, y: (o.ty + 0.5) * TILE, kind: o.kind });
    this.flowTimer = Math.min(this.flowTimer, 0.1);
    if (o.kind === 'barrel') this.explode((o.tx + 0.5) * TILE, (o.ty + 0.5) * TILE);
  }

  /** ドラム缶の爆発：周りのゾンビを吹き飛ばす（プレイヤーも巻き込む）。隣のドラム缶に誘爆 */
  private explode(x: number, y: number): void {
    const R = 130;
    this.events.push({ k: 'boom', x, y });
    this.makeNoise(x, y, 650, true);
    for (const z of this.zombies) {
      if (z.dead) continue;
      const d = Math.hypot(z.x - x, z.y - y);
      if (d < R) this.damageZombie(z, 130 * (1 - d / (R * 1.4)), -1, z.x - x, z.y - y, 420, true);
    }
    for (const p of this.players) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < R) this.damagePlayer(p, 38 * (1 - d / (R * 1.3)));
    }
    const tx = Math.floor(x / TILE);
    const ty = Math.floor(y / TILE);
    for (let yy = ty - 3; yy <= ty + 3; yy++)
      for (let xx = tx - 3; xx <= tx + 3; xx++) {
        const ob = this.world.objAt(xx, yy);
        if (ob && ob.kind === 'barrel') this.destroyObj(ob);
      }
  }
}

function toObjSnap(o: ObjSnap): ObjSnap {
  return { id: o.id, kind: o.kind, tx: o.tx, ty: o.ty, hp: Math.ceil(o.hp), maxHp: o.maxHp, ready: o.ready };
}
