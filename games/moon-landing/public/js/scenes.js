/**
 * 遊び方の図の場面：tilt（傾けて噴射する） / land（両足で降りる）
 */

import { draw, W } from './render.js';
import { createGame, padY, STAGES, FOOT } from './game.js';

export function tiltState() {
    const state = createGame({ stage: 1 });
    Object.assign(state, { started: true, x: 150, y: 230, vx: 16, vy: 12, a: 0.4, input: 4 });
    return state;
}

export function landState() {
    const state = createGame({ stage: 0 });
    const [left, right] = STAGES[0].pad;
    Object.assign(state, { started: true, x: (left + right) / 2, y: padY(0) - FOOT.y - 16, vy: 10 });
    return state;
}

export const SCENES = {
    tilt: {
        view: [60, 180, 200, 110], width: 240,
        label: '右へ傾いた着陸船が噴射して、右上へ進もうとしている',
        cap: '傾けて<b>噴射</b>すると、頭の向きへ進みます。',
        draw(ctx) { draw(ctx, tiltState()); }
    },
    land: {
        view: [0, 0, W, 470], width: 190,
        label: '上に3つの条件が○で並び、緑の場所へ着陸船がまっすぐ降りる',
        cap: '3つの<b>○</b>をそろえて、旗の間へ降ります。',
        draw(ctx) { draw(ctx, landState()); }
    }
};
