/**
 * 遊び方の図：盤と同じ描き方（board-view.js）で、手の前と後を並べる（docs/help-pictures.md）
 *   場面：turn（1歩動いて、1マス落とす）
 * 図の局面は、ルール（rules.js）の関数で作る
 */

import { miniBoard } from './board-view.js';
import { createState, applyTo, stepsOf } from './rules.js';

// 短い盤の始まりから、白が1歩動いて、黒のとなりの床を落とした局面
export function turnSample() {
    const start = createState('short');
    const to = stepsOf(start, 1)[0];
    const moved = applyTo(start, { type: 'move', to });
    const pt = stepsOf(moved, 2)[0];
    return { start, to, pt, after: applyTo(moved, { type: 'drop', pt }) };
}

const panel = (label, before, after, cap) => `<div class="pic"><div class="pic-panel" role="img" aria-label="${label}">${before}<span class="pic-arrow" aria-hidden="true">→</span>${after}</div><div class="pic-cap">${cap}</div></div>`;

const SCENES = {
    turn: () => {
        const { start, to, pt, after } = turnSample();
        return panel('白の駒が1歩動き、そのあと黒の駒のとなりの床が1マス落ちて、×の穴になる',
            miniBoard(start, { [to]: 'target' }), miniBoard(after, { [pt]: 'recommended' }),
            '白が丸の印の床へ<b>動き</b>、続けて★の床を<b>落とします</b>（×の穴）。');
    }
};

export const pic = (name) => SCENES[name]();
