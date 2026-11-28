// ============================================================
// エントリーポイント・UI制御（タイトル / プレイヤー名 / ロビー / リザルト）
// ============================================================
import { openAchv } from './ui/AchvPanel';
import './style.css';
import { MAX_PLAYERS, PLAYER_COLORS } from './game/constants';
import { audio } from './game/Audio';
import { HostSimulation } from './game/Engine';
import { GameSession } from './game/GameSession';
import { loadRejoin, NetworkManager, sanitizeName } from './network/NetworkManager';
import { addRecord, JOBS, levelOf, loadProfile, loadRecords, type Profile, saveProfile, SKILLS } from './game/progression';
import { TitleBackdrop } from './ui/TitleBackdrop';
import { padSettings } from './ui/Gamepad';
import { type LocalPlayerCfg, LocalSetup } from './ui/LocalSetup';
import { clearSave, describeSave, loadSave } from './game/save';
import type { SaveData } from './game/Engine';
import type { GameMode, ObjKind, GameResult, LobbyPlayer, RunMode, StartInfo } from './types';
import { cleanMods, MODS, modMult } from './game/mods';
import { loadWeekly, saveWeekly, type Weekly, weeklyFor } from './game/weekly';
import { type Region, REGION_DESC, REGION_NAME } from './game/region';
import { decodeScenario, encodeScenario, goalText, type Scenario } from './game/scenario';
import { isUnlocked, recordRun, UNLOCKS, unlockedIds } from './game/unlocks';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const NAME_KEY = 'deadnights2d.name';

const canvas = $<HTMLCanvasElement>('game');
const screens = {
  title: $('screen-title'),
  lobby: $('screen-lobby'),
  result: $('screen-result'),
};

let net: NetworkManager | null = null;
let session: GameSession | null = null;
let mode: GameMode = 'solo';

// ---------------- プレイヤー名（localStorage に保存） ----------------

const nameInput = $<HTMLInputElement>('input-name');
try {
  nameInput.value = localStorage.getItem(NAME_KEY) ?? '';
} catch {
  /* プライベートモード等では保存できない */
}
nameInput.addEventListener('input', () => {
  try {
    localStorage.setItem(NAME_KEY, nameInput.value.trim().slice(0, 10));
  } catch {
    /* ignore */
  }
});
const playerName = () => nameInput.value.trim().slice(0, 10);

// ---------------- サウンド ----------------

// ブラウザの自動再生制限：最初のクリック/キー入力で音を有効化
const unlockAudio = () => audio.unlock();
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('keydown', unlockAudio);

const volMusic = $<HTMLInputElement>('vol-music');
const volSfx = $<HTMLInputElement>('vol-sfx');
volMusic.value = String(Math.round(audio.settings.music * 100));
volSfx.value = String(Math.round(audio.settings.sfx * 100));
volMusic.addEventListener('input', () => audio.setMusicVolume(Number(volMusic.value) / 100));
volSfx.addEventListener('input', () => {
  audio.setSfxVolume(Number(volSfx.value) / 100);
});
volSfx.addEventListener('change', () => audio.handleEvent({ k: 'pop', x: 0, y: 0, t: '', c: '', id: -1, s: 'loot' }, -1));


// ---------------- 画面切り替え ----------------

const backdrop = new TitleBackdrop($<HTMLCanvasElement>('title-bg'));

function show(name: keyof typeof screens | null): void {
  for (const [k, el] of Object.entries(screens)) el.classList.toggle('hidden', k !== name);
  backdrop.show(name !== null);
  if (name === 'title') {
    renderProfile();
    renderContinue();
  }
}

/** タイトル：セーブがあれば「続きから」を出す */
function renderContinue(): void {
  const d = loadSave();
  $('continue-box').classList.toggle('hidden', !d);
  if (d) $('continue-desc').textContent = describeSave(d);
}

/** 新しく始めるときは、セーブが上書きされることを確認する */
function confirmOverwrite(): boolean {
  return !loadSave() || window.confirm('新しく始めると、今のセーブ（' + describeSave(loadSave()!) + '）は上書きされます。よろしいですか？');
}

/** 部屋を作って「続きから」を選んだとき、ロビーの開始でセーブを使う */
let continueSave: SaveData | null = null;

/** タイトル：このブラウザに保存されたスキルと記録 */
function renderProfile(): void {
  const prof = loadProfile();
  const box = $('profile-box');
  const recs = loadRecords().slice(0, 3);
  const recHtml = recs.length
    ? `<div class="pb-recs"><span>戦績 TOP3</span>${recs
        .map((r, i) => `<div class="pb-rec"><i>${i + 1}</i>${r.ending === 'cure' ? '💉 治療薬 ' : r.won ? '🚁 救助 ' : ''}DAY ${r.day}・${r.score ? `${r.score}点` : `撃破 ${r.kills}`}${r.mods?.length ? `（変化${r.mods.length}）` : ''}<small>${r.mode === 'solo' ? 'ソロ' : `${r.players}人`}・${new Date(r.at).toLocaleDateString()}</small></div>`)
        .join('')}</div>`
    : '';
  box.innerHTML = `<div class="pb-title"><span>保存済みの記録</span><span>最長生存 <b>${prof.bestDay}</b> 日 ・ 持ち帰り総額 <b>${prof.banked}</b></span></div>${SKILLS.map(
    (sk, i) => `<div class="pb-skill">${sk.name}<b>Lv${levelOf(prof.xp[i] ?? 0)}</b></div>`,
  ).join('')}${recHtml}`;
}

/** ロビーのカード用：スキルのレベル表示 */
function skillPips(prof: Profile | undefined): string {
  return SKILLS.map((sk, i) => {
    const lv = levelOf(prof?.xp[i] ?? 0);
    return `<div class="op-skill">${sk.name} <span>Lv${lv}</span><div class="pipbar">${Array.from({ length: 10 }, (_, k) => `<i class="${k < lv ? 'on' : ''}"></i>`).join('')}</div></div>`;
  }).join('');
}

// ---------------- モード（新しく始めるとき：30 日で救助／期限なし） ----------------
let runMode: RunMode = 'd30';
try {
  const v = localStorage.getItem('dn2d.run');
  if (v === 'd30' || v === 'endless') runMode = v;
} catch {
  /* 既定値 */
}
function renderRunMode(): void {
  for (const b of document.querySelectorAll<HTMLElement>('[data-run]')) b.classList.toggle('on', b.dataset.run === runMode);
}
document.getElementById('run-row')?.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-run]');
  if (!b) return;
  runMode = b.dataset.run === 'endless' ? 'endless' : 'd30';
  try {
    localStorage.setItem('dn2d.run', runMode);
  } catch {
    /* 無視 */
  }
  renderRunMode();

});
renderRunMode();

// ---------------- 解放要素：まだ選べない物には 🔒 と条件 ----------------
function baseUnlocks(): string[] {
  const ok = unlockedIds();
  return UNLOCKS.filter((u) => u.kind === 'base' && ok.has(u.id)).map((u) => u.ref);
}
function lockHint(kind: 'start' | 'job' | 'mod', ref: string): string {
  const u = UNLOCKS.find((x) => x.kind === kind && x.ref === ref);
  return u ? `🔒 解放の条件：${u.hint}` : '';
}

// ---------------- 職業（自分の。プロフィールに保存して、部屋の主に送る） ----------------
function renderJobs(): void {
  const prof = loadProfile();
  let cur = prof.job ?? 'none';
  if (!isUnlocked('job', cur)) {
    cur = 'none';
    prof.job = 'none';
    saveProfile(prof);
  }
  const box = document.getElementById('job-opts');
  if (!box) return;
  box.innerHTML = JOBS.map((j) => {
    const open = isUnlocked('job', j.id);
    return `<button class="btn small mod-chip ${j.id === cur ? 'on' : ''} ${open ? '' : 'locked'}" data-job="${j.id}" title="${open ? j.desc : lockHint('job', j.id)}" ${open ? '' : 'disabled'}><b>${open ? '' : '🔒'}${j.name}</b></button>`;
  }).join('');
  $('job-desc').textContent = JOBS.find((j) => j.id === cur)?.desc ?? '';
}
document.getElementById('job-opts')?.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-job]');
  if (!b) return;
  const prof = loadProfile();
  prof.job = b.dataset.job as Profile['job'];
  saveProfile(prof);
  renderJobs();
});
renderJobs();

// ---------------- 始め方（新しく始めるとき） ----------------
let runStart = 'base';
try {
  const v = localStorage.getItem('dn2d.start');
  if (v === 'cabin' || v === 'city' || v === 'car') runStart = v;
} catch {
  /* 既定 */
}
function renderStart(): void {
  if (!isUnlocked('start', runStart)) runStart = 'base';
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-start]')) {
    const open = isUnlocked('start', b.dataset.start!);
    b.classList.toggle('on', b.dataset.start === runStart);
    b.classList.toggle('locked', !open);
    b.disabled = !open;
    b.title = open ? '' : lockHint('start', b.dataset.start!);
  }
}
document.getElementById('start-row')?.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-start]');
  if (!b) return;
  runStart = b.dataset.start!;
  try {
    localStorage.setItem('dn2d.start', runStart);
  } catch {
    /* 無視 */
  }
  renderStart();
});
renderStart();

// ---------------- ルールの変化（新しく始めるとき） ----------------
let runMods: string[] = [];
try {
  runMods = cleanMods(JSON.parse(localStorage.getItem('dn2d.mods') || '[]'));
} catch {
  /* なし */
}
function renderMods(): void {
  const box = document.getElementById('mods-chips');
  if (!box) return;
  runMods = runMods.filter((id) => isUnlocked('mod', id));
  box.innerHTML = MODS.map((d) => {
    const open = isUnlocked('mod', d.id);
    return `<button class="btn small mod-chip ${runMods.includes(d.id) ? 'on' : ''} ${open ? '' : 'locked'}" data-mod-id="${d.id}" title="${open ? d.desc : lockHint('mod', d.id)}" ${open ? '' : 'disabled'}><b>${open ? '' : '🔒'}${d.name}</b><small>×${d.mult}</small></button>`;
  }).join('');
  $('mods-mult').textContent = `×${modMult(runMods)}`;
  $('mods-list').textContent = runMods.length ? MODS.filter((d) => runMods.includes(d.id)).map((d) => d.name).join('・') : '（なし・クリックで選ぶ）';
}
document.getElementById('mods-chips')?.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-mod-id]');
  if (!b) return;
  const id = b.dataset.modId!;
  runMods = runMods.includes(id) ? runMods.filter((x) => x !== id) : [...runMods, id];
  try {
    localStorage.setItem('dn2d.mods', JSON.stringify(runMods));
  } catch {
    /* 無視 */
  }
  renderMods();
});
renderMods();

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function setStatus(id: string, text: string, error = false): void {
  const el = $(id);
  el.textContent = text;
  el.classList.toggle('error', error);
}

let toastTimer = 0;
function toast(text: string): void {
  const el = $('toast');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.add('hidden'), 2500);
}

function setTitleButtonsDisabled(disabled: boolean): void {
  for (const id of ['btn-solo', 'btn-host', 'btn-join']) $<HTMLButtonElement>(id).disabled = disabled;
}

function goTitle(message = '', error = false): void {
  endSession();
  net?.destroy();
  net = null;
  show('title');
  setTitleButtonsDisabled(false);
  setStatus('title-status', message, error);
}

// ---------------- ゲームセッション ----------------

function startSession(m: GameMode, info: StartInfo, localId: number, sim?: HostSimulation): void {
  endSession();
  mode = m;
  show(null);
  session = new GameSession({
    mode: m,
    canvas,
    localId,
    info,
    sim,
    net: net ?? undefined,
    roomCode: net?.roomCode,
    onGameOver: (r) => {
      endSession();
      showResult(r);
    },
  });
  session.start();
  if (import.meta.env.DEV) Object.assign(window, { __session: session, __net: net });
}

/** ソロ/ホスト：シミュレーションを作って開始 */
function startAsHost(m: 'solo' | 'host', players: LobbyPlayer[], save: SaveData | null = null, weekly: Weekly | null = null): void {
  const sc = !save && !weekly ? activeScenario : null;
  const sim = save ? HostSimulation.fromSave(players, save) : new HostSimulation(players, weekly ? weekly.seed : sc ? sc.seed : (Math.random() * 0x7fffffff) | 0);
  if (!save) {
    // 週替わりの挑戦：誰でも同じ地図・同じ条件（30 日モード）
    sim.setRunMode(weekly ? 'd30' : runMode);
    sim.setMods(weekly ? weekly.mods : runMods);
    sim.setStart(weekly ? weekly.start : runStart);
    if (weekly) sim.weekly = weekly.key;
    else if (sc) {
      // シナリオ：コードの条件どおり（解放の初期設備は付けない）
      sim.setRunMode(sc.run);
      sim.setMods(sc.mods);
      sim.setStart(sc.start);
      sim.scenName = sc.name;
      if (sc.goal === 'days' || sc.goal === 'kills') sim.scen = { name: sc.name, goal: sc.goal, n: sc.n };
      sim.events.push({ k: 'banner', t: `シナリオ「${sc.name}」`, s: `目標：${goalText(sc)}`, c: '#f0d070', snd: 'day' });
    } else sim.applyBaseUnlocks(baseUnlocks());
  }
  // 続きからのときは、生成直後からの変化をすべてゲストに渡す
  const info: StartInfo = sim.startInfo(players);
  if (m === 'host') net?.startGame(info);
  // 開発時のみ：コンソールから時間を進めるなどのデバッグ用
  if (import.meta.env.DEV) Object.assign(window, { __sim: sim, __audio: audio, __place: (k: ObjKind, x: number, y: number) => sim.debugPlace(k, x, y) });
  startSession(m, info, 0, sim);
}

function endSession(): void {
  session?.stop();
  session = null;
  canvas.style.display = '';
}

// ---------------- ローカル協力（画面分割） ----------------

/** 人数ごとの枠：2 人＝左右、3 人＝左／右上／右下 */
function splitRects(n: number): Partial<CSSStyleDeclaration>[] {
  if (n <= 2) return [{ left: '0', top: '0', width: '50%', height: '100%' }, { left: '50%', top: '0', width: '50%', height: '100%' }];
  return [
    { left: '0', top: '0', width: '50%', height: '100%' },
    { left: '50%', top: '0', width: '50%', height: '50%' },
    { left: '50%', top: '50%', width: '50%', height: '50%' },
  ];
}

function startLocal(cfg: LocalPlayerCfg[], save: SaveData | null): void {
  endSession();
  net?.destroy();
  net = null;
  mode = 'solo';
  show(null);
  const players: LobbyPlayer[] = cfg.map((c, i) => ({ id: i, name: sanitizeName(c.name, i), prof: i === 0 ? loadProfile() : undefined }));
  const sim = save ? HostSimulation.fromSave(players, save) : new HostSimulation(players, (Math.random() * 0x7fffffff) | 0);
  if (!save) {
    sim.setRunMode(runMode);
    sim.setMods(runMods);
    sim.setStart(runStart);
    sim.applyBaseUnlocks(baseUnlocks());
  }
  const info: StartInfo = sim.startInfo(players);
  if (import.meta.env.DEV) Object.assign(window, { __sim: sim, __audio: audio });
  canvas.style.display = 'none';
  const rects = splitRects(cfg.length);
  const views = cfg.map((_, i) => {
    const root = document.createElement('div');
    root.className = `vp vp-${i}`;
    Object.assign(root.style, rects[i]);
    const c = document.createElement('canvas');
    c.id = 'game';
    root.appendChild(c);
    document.body.appendChild(root);
    return { root, c };
  });
  const primary = new GameSession({
    mode: 'solo',
    canvas: views[0].c,
    localId: 0,
    info,
    sim,
    root: views[0].root,
    device: cfg[0].device,
    onGameOver: (r) => {
      endSession();
      showResult(r);
    },
  });
  primary.locals = cfg.slice(1).map(
    (c, k) =>
      new GameSession({ mode: 'solo', canvas: views[k + 1].c, localId: k + 1, info, sim, root: views[k + 1].root, device: c.device, secondary: true, onGameOver: () => {} }),
  );
  session = primary;
  primary.start();
  for (const l of primary.locals) l.start();
  if (import.meta.env.DEV) Object.assign(window, { __session: primary, __locals: primary.locals });
}

const localSetup = new LocalSetup();
$('btn-local').addEventListener('click', () => {
  localSetup.show(sanitizeName(playerName(), 0), !!loadSave(), (cfg, cont) => {
    if (!cont && !confirmOverwrite()) return;
    startLocal(cfg, cont ? loadSave() : null);
  });
});

/** 第 2 章へ：救助ヘリで別の地域へ。持ち物・仲間の一部を持っていく */
function startNextChapter(r: GameResult, region: Region): void {
  if (!r.carry) return;
  const players: LobbyPlayer[] = mode === 'host' && net ? net.players : [{ id: 0, name: sanitizeName(playerName(), 0), prof: loadProfile() }];
  const sim = new HostSimulation(players, (Math.random() * 0x7fffffff) | 0, { region, chapter: (r.chapter ?? 1) + 1 });
  sim.setRunMode(r.run ?? runMode);
  sim.setMods(r.mods ?? []);
  sim.carryIn(r.carry);
  const info = sim.startInfo(players);
  const m = mode === 'host' ? 'host' : 'solo';
  if (m === 'host') net?.startGame(info);
  if (import.meta.env.DEV) Object.assign(window, { __sim: sim });
  startSession(m, info, 0, sim);
}

function showResult(r: GameResult): void {
  // 救助されたら：次の章（港町・山岳）へ進める（ゲストはホストを待つ）
  {
    let nx = document.getElementById('result-next');
    if (!nx) {
      nx = document.createElement('div');
      nx.id = 'result-next';
      nx.className = 'result-next';
      $('btn-result-back').before(nx);
    }
    nx.innerHTML = '';
    if (r.won && r.carry) {
      if (mode === 'guest') nx.innerHTML = '<small>ホストが次の章を始めるのを待っています…</small>';
      else {
        nx.innerHTML = `<b>第 ${(r.chapter ?? 1) + 1} 章へ</b><small>救助ヘリで次の地域へ。武器・リュック・バッグの 8 枠・所持金・設計図・生存者 2 人を持っていける</small>${(['port', 'mountain'] as Region[]).map((g) => `<button class="btn" data-region="${g}"><b>${REGION_NAME[g]}</b><small>${REGION_DESC[g]}</small></button>`).join('')}`;
        nx.querySelectorAll<HTMLButtonElement>('[data-region]').forEach((b) => b.addEventListener('click', () => startNextChapter(r, b.dataset.region as Region)));
      }
    }
  }
  if (r.won) audio.victory();
  else audio.gameOver();
  const head = $('result-head');
  const cured = r.ending === 'cure';
  head.textContent = r.ending === 'goal' ? 'CLEAR' : cured ? 'CURED' : r.won ? 'RESCUED' : 'K.I.A.';
  head.classList.toggle('won', !!r.won);
  $('result-sub').textContent = r.ending === 'goal'
    ? `シナリオ「${r.scenario ?? ''}」の目標を達成した！（DAY ${r.day}）`
    : cured
    ? `治療薬の製法を世界へ送った！（${r.run === 'd30' ? '30日モード' : '期限なしモード'}・DAY ${r.day}・手記 ${r.notes ?? 0}/24）`
    : r.won
    ? `救助ヘリで脱出した！（${r.run === 'd30' ? '30日モード' : '期限なしモード'}・DAY ${r.day}・手記 ${r.notes ?? 0}/24）`
    : r.run === 'd30'
      ? `救助まで あと ${Math.max(0, 30 - r.day)} 日だった・手記 ${r.notes ?? 0}/24`
      : `読んだ手記 ${r.notes ?? 0}/24`;
  // 日記：1 日ごとの振り返り
  {
    let jr = document.getElementById('result-journal');
    if (!jr) {
      jr = document.createElement('details');
      jr.id = 'result-journal';
      jr.className = 'result-journal';
      $('result-record').after(jr);
    }
    const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    const js = r.journal ?? [];
    jr.innerHTML = js.length ? `<summary>日記（${js.length} 日分）</summary>${js.map((j) => `<div class="rj-day"><b>DAY ${j.day}</b>${j.lines.map((l) => `<span>${esc(l)}</span>`).join('')}</div>`).join('')}` : '';
  }
  if (r.score) $('result-sub').textContent += ` ・ 点数 ${r.score}${r.mods?.length ? `（ルールの変化 ×${modMult(r.mods)}）` : ''}`;
  if (r.weekly && r.score !== undefined) {
    const best = saveWeekly(r.weekly, { score: r.score, day: r.day, won: !!r.won });
    $('result-sub').textContent += ` ・ 週替わりの挑戦${best ? '：今週のベスト更新！' : ''}`;
    renderWeekly();
  }
  // 自分のスキル経験値・記録を保存（次回に引き継ぐ）
  const mine = r.players.find((p) => p.id === (net?.localId ?? 0));
  if (mine) {
    const prof = loadProfile();
    prof.xp = mine.xp.map((v, i) => Math.max(v, prof.xp[i] ?? 0));
    prof.bestDay = Math.max(prof.bestDay, r.day);
    prof.banked += mine.value;
    saveProfile(prof);
    // 戦績（上位10件）に追加
    const { rank, best } = addRecord({ at: Date.now(), name: mine.name, day: r.day, kills: mine.kills, value: mine.value, mode, players: r.players.length, won: r.won, ...(cured ? { ending: 'cure' as const } : {}), diary: (r.journal ?? []).map((j) => `DAY ${j.day}：${j.lines[1] ?? j.lines[0]}`).slice(-10), run: r.run, notes: r.notes, score: r.score, mods: r.mods });
    $('result-record').textContent = best ? '★ 自己ベスト更新！' : rank <= 10 ? `戦績 ${rank} 位` : '';
    // 解放要素：通算の記録に足して、新しく解放された物を知らせる
    const fresh = recordRun({ day: r.day, kills: mine.kills, titans: r.titans ?? 0, notes: r.notes ?? 0, won: !!r.won && !cured, cured, run: r.run, mods: r.mods });
    if (fresh.length) $('result-record').textContent += `　🔓 解放：${fresh.map((u) => u.name).join('・')}`;
    renderJobs();
    renderStart();
    renderMods();
  } else $('result-record').textContent = '';
  $('result-day').textContent = String(r.day);
  const body = $('result-body');
  body.innerHTML = '';
  for (const p of [...r.players].sort((a, b) => b.value - a.value)) {
    const tr = document.createElement('tr');
    const name = document.createElement('td');
    name.textContent = p.name + (p.id === (net?.localId ?? 0) ? ' (YOU)' : '');
    name.style.color = PLAYER_COLORS[p.id] ?? '#fff';
    name.style.fontWeight = '700';
    const kills = document.createElement('td');
    kills.textContent = String(p.kills);
    const value = document.createElement('td');
    value.textContent = String(p.value);
    tr.append(name, kills, value);
    body.append(tr);
  }
  $('btn-result-back').textContent = mode === 'solo' ? 'タイトルへ戻る' : 'ロビーへ戻る';
  show('result');
}

// ---------------- ロビー ----------------

function renderLobby(players: LobbyPlayer[]): void {
  const list = $('lobby-list');
  list.innerHTML = '';
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const p = players.find((pl) => pl.id === i);
    const li = document.createElement('li');
    if (p) {
      const me = (net?.localId ?? 0) === p.id;
      li.className = 'op-card';
      li.style.setProperty('--op', PLAYER_COLORS[i]);
      li.innerHTML = `
        <div class="op-slot"><span>P${i + 1} / OPERATOR</span><span>${p.prof?.bestDay ? `最長 ${p.prof.bestDay}日` : 'NEW'}</span></div>
        <div class="op-name" style="color:${PLAYER_COLORS[i]}">${esc(p.name)}</div>
        <div class="chips">${i === 0 ? '<span class="chip host">HOST</span>' : '<span class="chip">GUEST</span>'}${me ? '<span class="chip you">YOU</span>' : ''}<span class="chip ok">● 接続中</span></div>
        <div class="op-skills">${skillPips(p.prof)}</div>`;
    } else {
      li.className = 'op-card empty';
      li.innerHTML = `<div class="scan"></div>P${i + 1} — 接続待機中<br /><small>ルームIDで参加できます</small>`;
    }
    list.append(li);
  }
  setStatus(
    'lobby-status',
    net?.role === 'host'
      ? `参加者 ${players.length}/${MAX_PLAYERS}　準備ができたら開始してください${continueSave ? `（続きから：${describeSave(continueSave)}）` : ''}`
      : `参加者 ${players.length}/${MAX_PLAYERS}　ホストの開始を待っています…`,
  );
}

function showLobby(): void {
  if (!net) return;
  $('room-code').textContent = net.roomCode || '------';
  $('btn-start').classList.toggle('hidden', net.role !== 'host');
  renderLobby(net.players);
  show('lobby');
}

// ---------------- ボタン ----------------

$('btn-solo').addEventListener('click', () => {
  if (!confirmOverwrite()) return;
  net?.destroy();
  net = null;
  startAsHost('solo', [{ id: 0, name: sanitizeName(playerName(), 0), prof: loadProfile() }]);
});

// ---------------- 週替わりの挑戦 ----------------
const START_NAME: Record<string, string> = { base: '拠点', cabin: '森の山小屋', city: '街の真ん中', car: '車ひとつ' };
function renderWeekly(): void {
  const w = weeklyFor();
  const best = loadWeekly()[w.key];
  const el = document.getElementById('weekly-desc');
  if (el)
    el.textContent = `${w.label}：${START_NAME[w.start]}から・${MODS.filter((d) => w.mods.includes(d.id)).map((d) => d.name).join('・')}（×${modMult(w.mods)}）${best ? ` ／ 今週のベスト ${best.score}点${best.won ? '（救助）' : `（DAY ${best.day}）`}` : ''}`;
}
renderWeekly();
document.getElementById('btn-weekly')?.addEventListener('click', () => {
  if (!confirmOverwrite()) return;
  net?.destroy();
  net = null;
  startAsHost('solo', [{ id: 0, name: sanitizeName(playerName(), 0), prof: loadProfile() }], null, weeklyFor());
});

$('btn-host').addEventListener('click', () => {
  if (!confirmOverwrite()) return;
  continueSave = null;
  void openRoom();
});

$('btn-cont-solo').addEventListener('click', () => {
  const d = loadSave();
  if (!d) return renderContinue();
  net?.destroy();
  net = null;
  startAsHost('solo', [{ id: 0, name: sanitizeName(playerName(), 0), prof: loadProfile() }], d);
});

$('btn-cont-host').addEventListener('click', () => {
  continueSave = loadSave();
  if (!continueSave) return renderContinue();
  void openRoom();
});

$('btn-cont-del').addEventListener('click', () => {
  if (!window.confirm('セーブを消しますか？（元に戻せません）')) return;
  clearSave();
  renderContinue();
});

async function openRoom(): Promise<void> {
  setTitleButtonsDisabled(true);
  setStatus('title-status', 'ルームを作成中…（シグナリングサーバーに接続しています）');
  net?.destroy();
  const n = new NetworkManager();
  net = n;
  n.setHandlers({
    onLobby: (players) => {
      if (!session) renderLobby(players);
    },
    onInput: (id, f) => session?.receiveInput(id, f),
    onPeerLeft: (id) => {
      // ゲーム中なら席を残して再接続を待つ
      session?.setAway(id, true);
      toast(`P${id + 1} の通信が切れました（再接続を待っています）`);
    },
    onLateJoin: (id) => {
      const lp = n.players.find((q) => q.id === id);
      if (!lp || !session) return;
      session.addLatePlayer(lp);
      const info = session.rejoinInfo(n.players);
      if (info) n.sendStartTo(id, info);
      toast(`${lp.name} が途中から参加しました`);
    },
    onRejoin: (id) => {
      const info = session?.rejoinInfo(n.players);
      if (!info) return;
      n.sendStartTo(id, info);
      session?.setAway(id, false);
      toast(`P${id + 1} が再接続しました`);
    },
  });
  try {
    await n.host(playerName());
    if (net !== n) return;
    showLobby();
  } catch (err) {
    goTitle(`ルーム作成に失敗しました: ${(err as Error).message ?? err}`, true);
  }
}

async function joinRoom(): Promise<void> {
  const code = $<HTMLInputElement>('input-code').value.trim().toUpperCase();
  if (code.length !== 6) {
    setStatus('title-status', '6桁のルームIDを入力してください', true);
    return;
  }
  setTitleButtonsDisabled(true);
  setStatus('title-status', `ルーム ${code} に接続中…`);
  try {
    await connectGuest(code, null);
    showLobby();
  } catch (err) {
    goTitle((err as Error).message ?? String(err), true);
  }
}

/** ゲストとして接続（rejoin があれば、通信が切れる前の自分のスロットに戻る） */
async function connectGuest(code: string, rejoin: ReturnType<typeof loadRejoin>): Promise<void> {
  net?.destroy();
  const n = new NetworkManager();
  net = n;
  n.setHandlers({
    onLobby: (players) => {
      if (!session && !screens.lobby.classList.contains('hidden')) renderLobby(players);
    },
    onStart: (info) => {
      hideReconnect();
      startSession('guest', info, n.localId);
    },
    onSnapshot: (s) => session?.receiveSnapshot(s),
    onGameOver: (r) => {
      setTimeout(() => {
        if (net !== n) return;
        endSession();
        showResult(r);
      }, 1800);
    },
    onHostLost: (reason) => {
      if (net !== n) return;
      // ゲーム中に切れたら、自動で再接続を試みる
      if (session && mode === 'guest') void reconnect(code);
      else goTitle(reason, true);
    },
  });
  await n.join(code, playerName(), rejoin);
  if (net !== n) throw new Error('接続が取り消されました');
}

// ---------------- ゲスト：再接続 ----------------

let reconnecting = false;
function hideReconnect(): void {
  reconnecting = false;
  $('reconnect').classList.add('hidden');
}
async function reconnect(code: string): Promise<void> {
  if (reconnecting) return;
  reconnecting = true;
  endSession();
  $('reconnect').classList.remove('hidden');
  for (let i = 1; i <= 20 && reconnecting; i++) {
    $('reconnect-msg').textContent = `ホストとの接続が切れました。再接続しています…（${i}/20）`;
    await new Promise((r) => setTimeout(r, 2500));
    if (!reconnecting) return;
    try {
      await connectGuest(code, loadRejoin());
      $('reconnect-msg').textContent = 'つながりました。ワールドを受け取っています…';
      return; // 開始情報（onStart）が届くとゲームに戻る
    } catch (err) {
      const msg = (err as Error).message ?? String(err);
      // ホストに断られた（席が空けられた等）ならあきらめる
      if (msg.includes('進行中') || msg.includes('満員')) {
        hideReconnect();
        goTitle(`再接続できませんでした：${msg}`, true);
        return;
      }
    }
  }
  if (reconnecting) {
    hideReconnect();
    goTitle('再接続できませんでした（ホストが見つかりません）', true);
  }
}
$('reconnect-cancel').addEventListener('click', () => {
  hideReconnect();
  goTitle();
});

$('btn-join').addEventListener('click', joinRoom);
$<HTMLInputElement>('input-code').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') joinRoom();
});

$('btn-copy').addEventListener('click', async () => {
  const code = net?.roomCode ?? '';
  try {
    await navigator.clipboard.writeText(code);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = code;
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast(`ルームID ${code} をコピーしました`);
});

$('btn-start').addEventListener('click', () => {
  if (!net || net.role !== 'host') return;
  startAsHost('host', net.players, continueSave);
  continueSave = null;
});

$('btn-leave').addEventListener('click', () => goTitle());

// ゲーム中の「終了」：ソロ・ホストは保存してタイトルへ（ゲストは退出）
$('btn-quit').addEventListener('click', () => {
  const msg = mode === 'guest' ? 'ルームから退出してタイトルに戻りますか？' : mode === 'host' ? '保存してルームを閉じ、タイトルに戻りますか？（仲間も切断されます）' : '保存してタイトルに戻りますか？';
  if (!window.confirm(msg)) return;
  hideReconnect();
  goTitle(mode === 'guest' ? '' : 'セーブしました。「続きから」で再開できます');
});

$('btn-result-back').addEventListener('click', () => {
  if (mode === 'solo' || !net) {
    goTitle();
    return;
  }
  if (net.role === 'host') net.returnToLobby();
  showLobby();
});

const roomParam = new URLSearchParams(location.search).get('room');
if (roomParam) $<HTMLInputElement>('input-code').value = roomParam.toUpperCase();

// ---------------- シナリオ ----------------
let activeScenario: Scenario | null = null;
function renderScenario(): void {
  const el = document.getElementById('scen-active');
  if (el) el.textContent = activeScenario ? `適用中：「${activeScenario.name}」 ${goalText(activeScenario)}（ソロ出撃・部屋を作るで始まる）` : '';
}
{
  const box = document.getElementById('scen-mods');
  if (box) box.innerHTML = MODS.map((d) => `<label class="scen-mod"><input type="checkbox" value="${d.id}" /> ${d.name}</label>`).join('');
  document.getElementById('btn-scen-make')?.addEventListener('click', () => {
    const seedIn = $<HTMLInputElement>('scen-seed').value.trim();
    const seed = /^\d+$/.test(seedIn) ? Number(seedIn) >>> 0 : (Math.random() * 0x7fffffff) | 0;
    $<HTMLInputElement>('scen-seed').value = String(seed);
    const goal = $<HTMLSelectElement>('scen-goal').value as Scenario['goal'];
    const sc: Scenario = {
      name: $<HTMLInputElement>('scen-name').value.trim() || 'シナリオ',
      seed,
      start: $<HTMLSelectElement>('scen-start').value as Scenario['start'],
      run: $<HTMLSelectElement>('scen-run').value as Scenario['run'],
      mods: [...document.querySelectorAll<HTMLInputElement>('#scen-mods input:checked')].map((i) => i.value) as Scenario['mods'],
      goal,
      ...(goal === 'days' || goal === 'kills' ? { n: Number($<HTMLInputElement>('scen-n').value) || 10 } : {}),
    };
    const code = encodeScenario(sc);
    $<HTMLInputElement>('scen-out').value = code;
    activeScenario = decodeScenario(code);
    renderScenario();
  });
  document.getElementById('btn-scen-copy')?.addEventListener('click', () => {
    const v = $<HTMLInputElement>('scen-out').value;
    if (v) void navigator.clipboard?.writeText(v).catch(() => {});
  });
  document.getElementById('btn-scen-load')?.addEventListener('click', () => {
    const sc = decodeScenario($<HTMLInputElement>('scen-code').value);
    if (!sc) {
      setStatus('title-status', 'シナリオのコードが読めません（コピーが欠けていないか確かめてください）', true);
      return;
    }
    activeScenario = sc;
    setStatus('title-status', `シナリオ「${sc.name}」を読み込みました：${goalText(sc)}`);
    renderScenario();
  });
  document.getElementById('btn-scen-clear')?.addEventListener('click', () => {
    activeScenario = null;
    renderScenario();
  });
}

show('title');

// コントローラー設定（タイトル画面）
$('btn-title-pad').addEventListener('click', () => padSettings().toggle(true));
$('btn-achv').addEventListener('click', () => openAchv(true));
