/**
 * 遊び方の図：事件の3枚と、見取り図の動き方、見せる順（docs/help-pictures.md）
 */

import { ROOMS, ROOM_BASE, CARD_NAMES, cardArt, movesFrom } from './cards.js';

const card = (id, note = '') => `<span class="pic-card">${cardArt(id)}<b>${CARD_NAMES[id]}</b>${note}</span>`;

const SCENES = {
    case: () => `<span class="pic-panel" role="img" aria-label="人物・道具・場所の札が1枚ずつ、事件の答えとして伏せられます">${card(0)}${card(7)}${card(13)}<small class="pic-note">この3枚の組を当てる</small></span>`,
    move: () => {
        const open = movesFrom(0);
        return `<span class="pic-panel" role="img" aria-label="図書室からは、${open.map(r => ROOMS[r]).join('、')}へ移れます"><span class="pic-map">${ROOMS.map((name, i) => `<span class="${i === 0 ? 'here' : open.includes(i) ? 'open' : ''}">${name}<small>${i === 0 ? '今ここ' : open.includes(i) ? '移れる' : ''}</small></span>`).join('')}</span></span>`;
    },
    show: () => `<span class="pic-panel" role="img" aria-label="左隣の人が持っていなければ次の人へ。持っている人が、1枚だけ尋ねた人に見せます"><small class="pic-note">左隣：持っていない → 次の人：</small>${card(ROOM_BASE + 1, '<small>1枚だけ見せる</small>')}</span>`
};

export const SCENE_NAMES = Object.keys(SCENES);

export const sceneHtml = (name) => SCENES[name]();

export function renderHelpPictures(root) {
    for (const el of root.querySelectorAll('[data-pic]')) {
        const name = el.dataset.pic;
        if (!SCENES[name]) continue;
        el.classList.add('pic');
        el.innerHTML = sceneHtml(name);
    }
}
