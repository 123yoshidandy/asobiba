/**
 * 遊び方の図：盤と同じ描き方（board-view.js）で、手の前と後を並べる（docs/help-pictures.md）
 *   場面：flip（飛び越えた印が裏返る）
 * 図の局面は、ルール（rules.js）の関数で作る
 */

import { miniBoard } from './board-view.js';
import { createState, applyTo, ringMoves, ringOf, markerOf, NEXT, POINTS } from './rules.js';

// 白の輪の先に、黒の印が2つ並んだ局面と、飛び越えて動かした局面
export function flipSample() {
    // まん中を通る一直線を探す
    const from = [...Array(POINTS).keys()].find(pt => {
        let p = pt;
        for (let i = 0; i < 6; i++) p = p < 0 ? -1 : NEXT[p][0];
        return p >= 0 && NEXT[pt].some(n => n < 0);
    });
    const line = [from];
    while (line.length < 4) line.push(NEXT[line.at(-1)][0]);
    const state = { ...createState(), phase: 'move' };
    state.pts = state.pts.slice();
    state.pts[from] = ringOf(1);
    state.pts[line[1]] = markerOf(2);
    state.pts[line[2]] = markerOf(2);
    const to = line[3];
    return { state, from, to, jumped: line.slice(1, 3), legal: ringMoves(state, from).includes(to), after: applyTo(state, { type: 'move', from, to }) };
}

const panel = (label, before, after, cap) => `<div class="pic"><div class="pic-panel" role="img" aria-label="${label}">${before}<span class="pic-arrow" aria-hidden="true">→</span>${after}</div><div class="pic-cap">${cap}</div></div>`;

const SCENES = {
    flip: () => {
        const { state, from, to, after } = flipSample();
        return panel('白の輪が黒の印2つを飛び越えると、輪のあった点に白の印が残り、飛び越えた印は白に裏返る',
            miniBoard(state, { [from]: 'selected', [to]: 'target' }), miniBoard(after, { [to]: 'last' }),
            '十字（＋）のある黒の印2つを飛び越えると、<b>白に裏返ります</b>。元の点には白の印が残ります。');
    }
};

export const pic = (name) => SCENES[name]();
