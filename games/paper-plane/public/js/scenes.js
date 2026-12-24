/**
 * 遊び方の図の場面：throw（弾いて飛ばす） / wind（上昇の風と輪）
 */

import { draw, W } from './render.js';
import { createGame, zoneAt, ringAt } from './game.js';

export function windState() {
    const state = createGame({ level: 'easy', seed: 3 });
    const zone = zoneAt(state, 0);
    Object.assign(state, { sub: 'fly', x: zone.from + 2, h: ringAt(state, 0).h, g: 0.3 });
    return state;
}

export const SCENES = {
    throw: {
        view: [0, 80, W, 340], width: 230,
        label: '台の上の紙飛行機から、右上へ点線が伸びている',
        cap: '<b>右上へ弾いて放す</b>と飛びます。',
        draw(ctx) { draw(ctx, createGame({ seed: 3 }), { power: 0.8, angle: 22 }, true); }
    },
    wind: {
        view: [0, 30, W, 360], width: 230,
        label: '上向きの矢印が並ぶ上昇の風の中を、紙飛行機が上っていく',
        cap: '<b>上昇の風</b>で高さをかせぎます。',
        draw(ctx) { draw(ctx, windState(), null, true); }
    }
};
