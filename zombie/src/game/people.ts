// ============================================================
// 生存者の人間関係と士気：拠点に保護した生存者には名前・性格・好物・苦手な相手がいる
//   士気（0〜100）で、毎朝作ってくれる物の量が変わる。ときどき頼みごとが依頼として届く
// ============================================================

import type { ItemId, Slot } from './items';

export type Trait = 'cheerful' | 'nervous' | 'worker' | 'glutton';
export const TRAIT_NAME: Record<Trait, string> = { cheerful: '陽気', nervous: '神経質', worker: '働き者', glutton: '食いしん坊' };
export const TRAIT_DESC: Record<Trait, string> = {
  cheerful: '毎朝みんなの士気 +1',
  nervous: '大群の夜・襲撃で士気が余計に下がる',
  worker: '作る物 ×1.3',
  glutton: '毎朝 2 食べる',
};

export interface Person {
  role: string;
  name: string;
  trait: Trait;
  /** 好物（毎朝この食べ物があると士気 +3。頼みごとにも出る） */
  like: ItemId;
  /** 苦手な相手（people の番号。いっしょにいると毎朝士気 -3） */
  foe?: number;
}

const NAMES = ['ケン', 'ミサキ', 'タクミ', 'ユイ', 'ゴロウ', 'ハナ', 'リョウ', 'アヤ', 'シンジ', 'ナオ', 'トオル', 'マユ'];
const LIKES: ItemId[] = ['stew', 'tea', 'mre', 'can'];
const FOOD: ItemId[] = ['stew', 'mre', 'can'];

export function makePerson(role: string, others: Person[], rnd: () => number = Math.random): Person {
  const used = new Set(others.map((p) => p.name));
  const free = NAMES.filter((n) => !used.has(n));
  const name = free.length ? free[Math.floor(rnd() * free.length)] : `生存者${others.length + 1}`;
  const traits: Trait[] = ['cheerful', 'nervous', 'worker', 'glutton'];
  const p: Person = { role, name, trait: traits[Math.floor(rnd() * traits.length)], like: LIKES[Math.floor(rnd() * LIKES.length)] };
  if (others.length && rnd() < 0.35) p.foe = Math.floor(rnd() * others.length);
  return p;
}

/** 士気で作る物の量の倍率 */
export const moraleMul = (m: number) => (m < 30 ? 0.5 : m >= 70 ? 1.5 : 1);
export const moraleLabel = (m: number) => (m < 30 ? '低い（作る物 ×0.5）' : m >= 70 ? '高い（作る物 ×1.5）' : 'ふつう（作る物 ×1）');

/** 毎朝の士気の変化：共有倉庫から食べ物を食べ、性格・相性・冬で変わる。返り値は [変化量, 理由] */
export function moraleMorning(people: Person[], stores: (Slot | null)[][], winter: boolean, morale: number): { d: number; why: string[]; eaten: number; hungry: number } {
  let d = 0;
  const why: string[] = [];
  let eaten = 0;
  let hungry = 0;
  const take = (ids: ItemId[]): ItemId | null => {
    for (const id of ids)
      for (const st of stores) {
        const s = st.find((x) => x && x.id === id && x.n > 0);
        if (s) {
          s.n--;
          if (s.n <= 0) st[st.indexOf(s)] = null;
          return id;
        }
      }
    return null;
  };
  let liked = 0;
  for (const p of people) {
    const meals = p.trait === 'glutton' ? 2 : 1;
    for (let k = 0; k < meals; k++) {
      const got = take([p.like, ...FOOD.filter((f) => f !== p.like)]);
      if (!got) hungry++;
      else {
        eaten++;
        if (got === p.like && k === 0) liked++;
      }
    }
  }
  if (hungry) {
    d -= 6 * hungry;
    why.push(`食べ物が足りない（${hungry} 食分） -${6 * hungry}`);
  }
  if (liked) {
    d += 3 * liked;
    why.push(`好物 +${3 * liked}`);
  }
  const cheer = people.filter((p) => p.trait === 'cheerful').length;
  if (cheer) {
    d += cheer;
    why.push(`陽気な仲間 +${cheer}`);
  }
  const foes = people.filter((p) => p.foe !== undefined && p.foe < people.length).length;
  if (foes) {
    d -= 3 * foes;
    why.push(`仲の悪い組 -${3 * foes}`);
  }
  if (winter) {
    d -= 2;
    why.push('冬 -2');
  }
  // 何もなければ 50 に向かって少しずつ戻る
  if (morale > 60) d -= 3;
  else if (morale < 40) d += 3;
  return { d, why, eaten, hungry };
}

/** 頼みごとに出る品 */
export const ASK_ITEMS: ItemId[] = ['coat', 'herbs', 'chem', 'cloth', 'tea', 'stew', 'medkit', 'valuables', 'electronics'];
