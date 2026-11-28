// ============================================================
// タイトル画面の「実績・図鑑」：取った実績と、図鑑の 5 分類を見る（このブラウザの記録）
// ============================================================

import { ACHVS, CODEX, loadAchv, loadCodex } from '../game/achievements';

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

let modal: HTMLDivElement | null = null;
let tab = 'achv';

function render(): void {
  if (!modal) return;
  const got = loadAchv();
  const cx = loadCodex();
  const nA = ACHVS.filter((a) => got[a.id]).length;
  const tabs = [['achv', `実績 ${nA}/${ACHVS.length}`], ...Object.entries(CODEX).map(([k, c]) => [k, `${c.name} ${c.items.filter((x) => cx[`${k}:${x.id}`]).length}/${c.items.length}`])];
  let body = '';
  if (tab === 'achv') {
    body = ACHVS.map((a) => {
      const ok = !!got[a.id];
      return `<div class="achv-item ${ok ? 'ok' : ''}" data-id="a-${a.id}"><b>${ok ? '🏆' : '🔒'} ${esc(a.name)}</b><span>${esc(a.desc)}</span></div>`;
    }).join('');
  } else {
    const c = CODEX[tab];
    body = c.items
      .map((x) => {
        const ok = !!cx[`${tab}:${x.id}`];
        return `<div class="achv-item ${ok ? 'ok' : ''}" data-id="c-${x.id}"><b>${ok ? esc(x.name) : '？？？'}</b></div>`;
      })
      .join('');
  }
  modal.innerHTML = `<div class="achv-card panel tac">
    <h2>実績・図鑑</h2>
    <div class="achv-tabs">${tabs.map(([k, l]) => `<button class="btn small ${k === tab ? 'primary' : 'ghost'}" data-tab="${k}">${esc(l)}</button>`).join('')}</div>
    <div class="achv-list">${body}</div>
    <div class="achv-foot"><button class="btn" data-act="close">閉じる</button></div>
  </div>`;
}

export function openAchv(show = true): void {
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'achv-modal';
    modal.className = 'hidden';
    document.body.appendChild(modal);
    modal.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const tb = t.closest<HTMLElement>('[data-tab]');
      if (tb) {
        tab = tb.dataset.tab!;
        render();
        return;
      }
      if (t.closest('[data-act="close"]') || t === modal) openAchv(false);
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && modal && !modal.classList.contains('hidden')) {
        e.stopImmediatePropagation();
        openAchv(false);
      }
    }, true);
  }
  if (show) render();
  modal.classList.toggle('hidden', !show);
}
