/**
 * 遊び方の図：画面と同じ描画（render.js）で小さな絵を描く（docs/help-pictures.md）
 *   場面：timing（打てる合図の輪） / flick（はじく向きと回転） / doubles（打つ順番）
 * 返る球と回転は、ルール（game.js）の computeShot・strokeFrom から作る
 */

import { drawTable, project, W } from './render.js';
import { createGame, computeShot, strokeFrom, arrivalOf, endX } from './game.js';

// 相手の球が、手元に届いた局面
export function timingState() {
    const state = createGame({ level: 'normal', seed: 1 });
    const shot = computeShot({ aim: 30, power: 40, cut: false }, { level: 'normal' });
    const flight = { hitter: 1, x0: 0, x1: shot.x, depth: shot.depth, spin: shot.spin, side: shot.side, tb: shot.tb, t2: shot.t2, fault: shot.fault };
    flight.t = arrivalOf(flight);
    state.sub = 'rally';
    state.flight = flight;
    state.racket = [endX(flight), 0];
    return state;
}

// 上へはじいたときと、下へはじいたときの打ち方
export const flicks = () => ({ up: strokeFrom(0, -120, 150), down: strokeFrom(0, 120, 150) });

function arrow(ctx, x, from, to) {
    ctx.strokeStyle = '#ffe27a';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(x, from);
    ctx.lineTo(x, to);
    const head = to < from ? 18 : -18;
    ctx.moveTo(x - 16, to + head);
    ctx.lineTo(x, to);
    ctx.lineTo(x + 16, to + head);
    ctx.stroke();
}

function label(ctx, value, x, y) {
    ctx.fillStyle = '#f6f8fb';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(value, x, y);
}

// ダブルスの4人が、打つ順に並んだ局面（自分がサーブする回）
export function doublesState() {
    const state = createGame({ level: 'normal', seed: 2, doubles: true });
    state.racket = [0.55, -0.55, -0.55, 0.55];
    state.sub = 'point';
    return state;
}

const SCENES = {
    doubles: {
        view: [0, 0, W, 450], width: 190,
        label: '打つ順番は、あなた、向かいの相手、相棒、もう1人の相手の順',
        cap: '数字の順に、<b>4人が交代で</b>打ちます。',
        draw(ctx) {
            drawTable(ctx, doublesState());
            [['1', 0.55, 0.14], ['2', -0.55, 0.86], ['3', -0.55, 0.14], ['4', 0.55, 0.86]].forEach(([n, x, u]) => {
                const p = project(x, u);
                label(ctx, n, p.x, p.y);
            });
        }
    },
    timing: {
        view: [0, 220, W, 240], width: 270,
        label: '手元に来た球のまわりに、黄色い輪が出ている',
        cap: '球が手元に来て<b>黄色い輪</b>が出たら、打ちどきです。',
        draw(ctx) {
            const state = timingState();
            drawTable(ctx, state);
            // 輪の位置を示す文字
            const p = project(endX(state.flight), -0.06);
            label(ctx, '今！', p.x > W / 2 ? p.x - 66 : p.x + 66, p.y);
        }
    },
    flick: {
        view: [0, 0, W, 160], width: 270,
        label: '上向きの矢印は前回転、下向きの矢印は下回転',
        cap: '指を<b>はじいて放す</b>向きで回転が決まります。',
        draw(ctx) {
            const { up, down } = flicks();
            ctx.fillStyle = '#10283a';
            ctx.fillRect(0, 0, W, 160);
            arrow(ctx, 90, 110, 20);
            arrow(ctx, 270, 20, 110);
            label(ctx, up.cut ? '下回転' : '▲ 前回転（速い）', 90, 138);
            label(ctx, down.cut ? '▼ 下回転（短い）' : '前回転', 270, 138);
        }
    }
};

export const SCENE_NAMES = Object.keys(SCENES);

// 画面に出す大きさ（CSS の px）。view は盤の座標の [x, y, 幅, 高さ]
export function sceneSize(name) {
    const { view: [, , vw, vh], width } = SCENES[name];
    return { w: width, h: Math.round(vh * width / vw) };
}

export function sceneHtml(name) {
    const { w, h } = sceneSize(name);
    const { label, cap } = SCENES[name];
    return `<span class="pic-panel" role="img" aria-label="${label}"><canvas class="pic-canvas" data-scene="${name}" width="${w * 2}" height="${h * 2}" style="width:${w}px;aspect-ratio:${w}/${h}" aria-hidden="true"></canvas></span><span class="pic-cap">${cap}</span>`;
}

export function drawScene(name, ctx) {
    const { view: [x, y, vw], width, draw } = SCENES[name];
    ctx.save();
    ctx.scale(width / vw, width / vw);
    ctx.translate(-x, -y);
    draw(ctx);
    ctx.restore();
}

export function renderHelpPictures(root) {
    for (const el of root.querySelectorAll('[data-pic]')) {
        const name = el.dataset.pic;
        if (!SCENES[name]) continue;
        el.classList.add('pic');
        el.innerHTML = sceneHtml(name);
        const ctx = el.querySelector('canvas').getContext('2d');
        if (!ctx) continue;
        ctx.scale(2, 2);
        drawScene(name, ctx);
    }
}
