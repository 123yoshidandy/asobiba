/**
 * 遊び方の図：画面と同じ品と客の絵（render.js）を並べる（docs/help-pictures.md）
 *   場面：order（注文の順に品をのせる） / score（点）
 * 注文と点は、ルール（game.js）の step・applyCommand から出す
 */

import { DISH_ART, faceArt } from './render.js';
import { createGame, step, applyCommand, DISH_NAMES, WRONG_COST } from './game.js';

// 最初の客が来た局面
export function orderState() {
    const state = createGame({ level: 'normal', seed: 3 });
    for (let i = 0; i < 2000 && !state.seats.some(Boolean); i++) step(state);
    return state;
}

// その客に、注文どおりに出したときと、違う品を出したときの点
export function scoreSample() {
    const served = (dishes) => {
        const state = orderState();
        const seat = state.seats.findIndex(Boolean);
        state.score = 100;
        for (const dish of dishes) applyCommand(state, { type: 'add', dish });
        applyCommand(state, { type: 'serve', seat });
        return state.score - 100;
    };
    const { order } = orderState().seats.find(Boolean);
    return { count: order.length, right: served(order), wrong: served([...order].reverse().concat('tea').slice(0, order.length + 1)) };
}

const items = (order) => order.map((d, i) => `<span class="pic-item"><b>${i + 1}</b>${DISH_ART[d]}<small>${DISH_NAMES[d]}</small></span>`).join('');

const SCENES = {
    order: () => {
        const seat = orderState().seats.find(Boolean);
        const names = seat.order.map(d => DISH_NAMES[d]).join('、');
        return `<span class="pic-panel" role="img" aria-label="客の注文は順に${names}。お盆にも同じ順で${names}をのせる">`
            + `<span class="pic-face">${faceArt(seat.face, 'wait')}</span><span class="pic-items">${items(seat.order)}</span>`
            + `<span class="pic-arrow">↓ 同じ順にのせる</span><span class="pic-items pic-tray">${items(seat.order)}</span></span>`
            + '<span class="pic-cap">注文はすぐ隠れます。<b>番号の順</b>に押してお盆にのせ、客を押します。</span>';
    },
    score: () => {
        const { count, right, wrong } = scoreSample();
        return `<span class="pic-panel pic-scores"><span class="pic-score"><span class="pic-face">${faceArt(1, 'happy')}</span><b>○ 注文どおり</b><span>${count}品で +${right}点</span></span>`
            + `<span class="pic-score"><span class="pic-face">${faceArt(2, 'angry')}</span><b>✕ 違うもの</b><span>${wrong}点</span></span></span>`
            + `<span class="pic-cap">違うものを出すと、客の待てる時間も<b>${WRONG_COST / 60}秒</b>へります。</span>`;
    }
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
