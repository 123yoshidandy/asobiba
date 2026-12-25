/**
 * 遊び方の図：盤と同じ描画（render.js の draw）で、やさしいの1面目を描く。抜いた後の形は game.js で出す
 * index.html の [data-pic] の中に描く。場面：pull（抜くと落ちる・違う色の器に落ちると失敗）
 */
import { createGame, applyCommand, boardOf } from './game.js';
import { draw, heightOf, W } from './render.js';

export function states() {
    const make = (pins) => {
        const state = createGame({ level: 'easy', stage: 0 });
        pins.forEach(pin => applyCommand(state, { type: 'pull', pin }));
        return state;
    };
    return { before: make([]), after: make([0]), miss: make([1]) };
}

export const NOTES = {
    before: ['抜く前', '部屋に玉が入っている'],
    after: ['左の底のピンを抜いた', '左の玉が下の部屋へ落ちて、止まる'],
    miss: ['✕ 右の底のピンを先に抜いた', '違う色の器に落ちて失敗']
};

export const SCENES = {
    pull: () => `<div class="pic">${Object.entries(NOTES).map(([key, [title, note]]) =>
        `<span class="pic-group"><b class="pic-note">${title}</b><canvas class="pic-board" data-state="${key}" role="img" aria-label="${title}。${note}"></canvas><span class="pic-note">${note}</span></span>`).join('')}</div>`
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const scene = SCENES[node.dataset.pic];
        if (scene) node.innerHTML = scene();
    });
    const all = states();
    root.querySelectorAll('canvas[data-state]').forEach(canvas => {
        const state = all[canvas.dataset.state];
        canvas.width = W * 3;
        canvas.height = heightOf(boardOf(state)) * 3;
        const ctx = canvas.getContext('2d');
        ctx.setTransform(3, 0, 0, 3, 0, 0);
        draw(ctx, state);
    });
}
