// ============================================================
// 交易：商人の一団が 3 日ごとに拠点へ来る（DAY 3・6・9…、夕方 18 時に去る）
//   売る＝持ち物を商人へ移すと 💰 が増える。買う＝商人の品を取ると 💰 が減る（持ち物と同じ操作）
//   貴重品・軍の機密書類・巨像の心臓は高く売れる（ほかの物は価値の 4 割）
// ============================================================

import { merchantBonus, merchantDiscount } from './factions';
import { addItem, emptyBag, ITEMS, type ItemId, rollQuality, type Slot } from './items';

/** 商人を「入れ物」として扱うための ID（車のトランクより小さく、建物の物より大きい） */
export const TRADE_ID = 899000;
/** 来る日：DAY 3 から 3 日ごと */
export const traderDay = (day: number, rep = 0): boolean => day >= 3 && day % (rep >= 70 ? 2 : 3) === 0;

const FULL: Partial<Record<ItemId, number>> = { valuables: 1, intel: 1, bheart: 1 };
/** 1 個の売値（0 = 買い取らない） */
export function sellPrice(id: ItemId, rep = 0): number {
  const v = ITEMS[id].value;
  if (v <= 0) return 0;
  return Math.floor((FULL[id] ? v : Math.max(1, v * 0.4)) * (1 + merchantBonus(rep)));
}
/** 1 個の買値（品質つきの武器は高い） */
export function buyPrice(s: Slot, rep = 0): number {
  const v = ITEMS[s.id].value;
  return Math.ceil(v * 1.6 * (1 + (s.w?.q ?? 0) * 0.5) * (1 - merchantDiscount(rep)));
}

/** 1 回で買う数と値段（弾は 10 発ずつ） */
export function buyLot(s: Slot, rep = 0): { n: number; price: number } {
  const n = ITEMS[s.id].cat === 'ammo' ? Math.min(s.n, 10) : 1;
  return { n, price: buyPrice(s, rep) * n };
}

/** 品ぞろえ：日が進むほど良い物 */
export function traderStock(day: number, rnd: () => number = Math.random, rep = 0): (Slot | null)[] {
  const c = emptyBag(16);
  const late = day >= 12 ? 1 : 0;
  const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
  addItem(c, 'ammo9', 40);
  addItem(c, 'ammo762', 30);
  addItem(c, 'shells', 16);
  addItem(c, pick(['ammo9ap', 'ammo762ap', 'slug'] as ItemId[]), 12);
  addItem(c, 'medkit', 2);
  addItem(c, pick(['stim', 'antitox', 'abx'] as ItemId[]), 1);
  addItem(c, 'mre', 2);
  addItem(c, pick(['tools', 'electronics', 'parts'] as ItemId[]), 2);
  addItem(c, 'upkit', 1 + late);
  addItem(c, 'blueprint', 1);
  addItem(c, pick(['scope', 'suppressor', 'extmag', 'holo', 'grip'] as ItemId[]), 1);
  addItem(c, pick(['pack2', 'pack3', 'coat', 'fuel'] as ItemId[]), 1);
  const w = pick(late ? (['rifle', 'dmr', 'hunting', 'shotgun'] as ItemId[]) : (['smg', 'shotgun', 'hunting'] as ItemId[]));
  addItem(c, w, 1, { mag: 0, ...rollQuality(1 + late + (rnd() < 0.3 ? 1 : 0), rnd) });
  // 関係が良いと特別な品（逸品の武器・軍用バックパック）
  if (rep >= 40) {
    addItem(c, pick(['rifle', 'dmr', 'shotgun'] as ItemId[]), 1, { mag: 0, ...rollQuality(3, rnd) });
    addItem(c, 'pack3', 1);
  }
  return c;
}
