/**
 * 遊び方の図：画面と同じもぐら・ひよこの絵（render.js）を並べる（docs/help-pictures.md）
 *   場面：targets（たたく相手と点）
 * 点は、ルール（game.js）の applyCommand から出す
 */

import { ART } from './render.js';
import { createGame, applyCommand } from './game.js';

// その相手を1回たたいたときの点（持ち点 100、連続なし）
export function pointsOf(type) {
    const state = createGame({ level: 'normal', seed: 1 });
    state.score = 100;
    state.holes[0] = { type, left: 30, hit: false };
    applyCommand(state, { type: 'hit', hole: 0 });
    return state.score - 100;
}

const TARGETS = [['mole', 'もぐら', '○ たたく'], ['gold', '王冠のもぐら', '○ すぐ引っこむ'], ['chick', '×札のひよこ', '✕ たたかない']];
const signed = (n) => `${n > 0 ? '+' : '−'}${Math.abs(n)}点`;

const SCENES = {
    targets: () => `<span class="pic-panel pic-targets" role="img" aria-label="${TARGETS.map(([t, name]) => `${name} ${signed(pointsOf(t))}`).join('、')}">`
        + TARGETS.map(([type, name, mark]) => `<span class="pic-target"><span class="pic-art">${ART[type]}</span><small>${name}</small><b>${signed(pointsOf(type))}</b><small>${mark}</small></span>`).join('')
        + '</span><span class="pic-cap">続けて当てると点がふえ、ひよこや空の穴をたたくと<b>連続が切れます</b>。</span>'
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
