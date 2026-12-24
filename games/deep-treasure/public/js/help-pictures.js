/**
 * 遊び方の図：画面と同じ札（art.js）で、小さな場面を描く（docs/help-pictures.md）
 */

import { cardHtml } from './art.js';

const note = (text) => `<span class="pic-note">${text}</span>`;

const SCENES = {
    dive: () => `${cardHtml({ t: 0, v: 2 })}${note('→ ほかの人が買うか → もらうか、流してさらに探る')}${cardHtml({ t: null, v: 0 })}${note('怪物は追い払うと真珠')}`,
    recruit: () => `${cardHtml({ t: 1, v: 4 })}${cardHtml({ t: 3, v: 3 })}${note('合計7・2部族の人物を招ける（蟹族の人物なら蟹を含む）')}`
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.classList.add('pic');
        el.innerHTML = SCENES[el.dataset.pic]();
    });
}
