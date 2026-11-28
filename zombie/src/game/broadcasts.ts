// ============================================================
// 謎の放送：無線から流れる手がかりで、隠された場所（物資の箱）を探す
//   場所の決め方（施設のそば・目印から・橋のたもと・施設の中の隅・下水道の真下・建物の 2 階）と、
//   言い回し（放送の声）を組み合わせて文を作る。地図には印を出さない（手がかりの文だけ）
// ============================================================

export type BcKind = 'near' | 'mark' | 'bridge' | 'corner' | 'below' | 'upstairs';

export interface Broadcast {
  id: number;
  kind: BcKind;
  /** 何番目の言い回しか */
  tpl: number;
  text: string;
  /** 箱の ID と、どの地図か（0 地上・1 地下・2 の 2 階） */
  crate: number;
  layer: number;
  tx: number;
  ty: number;
  day: number;
  found?: boolean;
}

/** 方角（タイルの差から） */
export function dir8(dx: number, dy: number): string {
  const a = Math.atan2(dy, dx);
  return ['東', '南東', '南', '南西', '西', '北西', '北', '北東'][(Math.round(a / (Math.PI / 4)) + 8) % 8];
}

/** 言い回し（kind ごと）。{a} = 場所の名前、{b} = 方角、{n} = 距離（m）、{c} = 隅 */
export const TEMPLATES: Record<BcKind, string[]> = {
  near: ['……こちら名無し。{a}の{b}、{n}m ほどの所に箱を置いてきた。使ってくれ', '……{a}を出て{b}へ{n}m。そこに残したものがある。……ザザッ', '聞こえるか。{a}から{b}へ{n}歩。……俺にはもう、取りに行けない'],
  mark: ['……{a}が見えるか。そこから{b}へ{n}m だ', '目印は{a}。{b}に{n}m 進め。……繰り返す、{b}に{n}m'],
  bridge: ['……{a}のたもと、{b}の岸に隠した', '{a}を{b}側へ渡りきった所だ。……ザッ……水に気をつけろ'],
  corner: ['……{a}の中、{c}の隅。棚の陰を見ろ', '{a}に立てこもっていた。{c}の隅に、残りを置いてある'],
  below: ['……下だ。{a}の真下、下水道に置いた。マンホールを探せ', '地上は危ない。{a}の地下、暗い水路のそばに……'],
  upstairs: ['……{a}の 2 階だ。階段を上がれ。奴らは上がってこない', '{a}の上の階に、まだ物資がある。……誰か、聞こえたら'],
};

/** 放送の数（言い回しの総数） */
export const BROADCAST_COUNT = Object.values(TEMPLATES).reduce((a, t) => a + t.length, 0);

export function fill(t: string, v: { a: string; b?: string; n?: number; c?: string }): string {
  return t.replaceAll('{a}', v.a).replaceAll('{b}', v.b ?? '').replaceAll('{n}', String(v.n ?? '')).replaceAll('{c}', v.c ?? '');
}
