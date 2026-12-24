/**
 * 遊び方の図の場面：flick（上へ弾く矢印） / bank（板に当てる）
 */

import { draw, W } from './render.js';
import { createGame, idealPower, launch, moveBall } from './game.js';

export function flickState() {
    const state = createGame({ level: 'easy', seed: 1 });
    return { state, drag: { power: idealPower(0), aim: 0 } };
}

export const SCENES = {
    flick: {
        view: [0, 0, W, 480], width: 190,
        label: 'ゴールの下で、上向きの矢印のように指を弾くと、球の道が点で出る',
        cap: '<b>上へ弾いて放す</b>と投げます。長いほど強くなります。',
        draw(ctx) {
            const { state, drag } = flickState();
            draw(ctx, state, drag);
            ctx.strokeStyle = '#ffe27a';
            ctx.lineWidth = 9;
            ctx.beginPath();
            ctx.moveTo(280, 440);
            ctx.lineTo(280, 320);
            ctx.moveTo(262, 342);
            ctx.lineTo(280, 320);
            ctx.lineTo(298, 342);
            ctx.stroke();
        }
    },
    bank: {
        view: [0, 0, W, 320], width: 240,
        label: '斜めの場所から、球を板に当てて輪へ落とす',
        cap: '斜めの場所では、<b>板の四角</b>をねらうこともできます。',
        draw(ctx) {
            const state = createGame({ level: 'normal', seed: 1 });
            state.shot = 3;
            const ball = launch(3, idealPower(3) + 0.02, 0.03);
            for (let i = 0; i < 46; i++) moveBall(ball);
            state.ball = ball;
            draw(ctx, state);
        }
    }
};
