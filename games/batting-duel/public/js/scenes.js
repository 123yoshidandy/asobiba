/**
 * 遊び方の図の場面：swing（打撃板を押す） / pitches（曲がる球と落ちる球）
 */

import { draw, screenBall, PAD, W } from './render.js';
import { createGame, flightFrames } from './game.js';

export function swingState() {
    const state = createGame({ level: 'easy', seed: 1 });
    const T = flightFrames('fast', 'easy');
    state.sub = 'pitch';
    state.pitch = { kind: 'fast', x: 0.4, y: 0.3, t: T, T, swung: { x: 0.4, y: 0.3 } };
    return state;
}

function label(ctx, value, x, y) {
    ctx.fillStyle = '#f6f8fb';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(value, x, y);
}

export const SCENES = {
    swing: {
        view: [0, 130, W, 370], width: 230,
        label: '球が手元に届いたとき、打撃板の同じ場所に十字の印がある',
        cap: '球が<b>手元に届く瞬間</b>に、打撃板の同じ場所を押します。',
        draw(ctx) {
            draw(ctx, swingState(), { guide: 'always' });
            label(ctx, 'ここを押す', PAD.cx + 92, PAD.cy - 24);
        }
    },
    pitches: {
        view: [0, 40, W, 270], width: 270,
        label: '曲がる球は横から曲がって来て、落ちる球は手元で下へ落ちる',
        cap: '曲がる球と落ちる球は、<b>終わりで動き</b>ます。',
        draw(ctx) {
            ctx.fillStyle = '#163b52';
            ctx.fillRect(0, 40, W, 270);
            for (const [kind, shift, name] of [['curve', -90, '曲がる'], ['drop', 90, '落ちる']]) {
                for (let k = 0.3; k <= 1.001; k += 0.1) {
                    const b = screenBall({ kind, x: 0, y: kind === 'drop' ? 0.7 : 0.2 }, k);
                    ctx.fillStyle = `rgba(255, 255, 255, ${0.25 + k * 0.75})`;
                    ctx.beginPath();
                    ctx.arc(b.x + shift, b.y, b.r, 0, Math.PI * 2);
                    ctx.fill();
                }
                label(ctx, name, W / 2 + shift, 290);
            }
        }
    }
};
