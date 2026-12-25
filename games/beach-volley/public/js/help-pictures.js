/**
 * 遊び方の図：画面と同じ描画（render.js）で小さな絵を描く（docs/help-pictures.md）
 *   場面：move（指の動かし方） / spike（跳んで打つ）
 */

import { drawCourt, W } from './render.js';
import { createGame } from './game.js';

export function spikeState() {
    const state = createGame({ seed: 1 });
    state.players[0] = { ...state.players[0], x: 140, h: 66, swing: 6 };
    state.players[1] = { ...state.players[1], x: 270 };
    state.ball = { x: 163, y: 138, vx: 4, vy: 3 };
    return state;
}

function arrow(ctx, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const d = Math.sqrt(dx * dx + dy * dy);
    const ux = dx / d;
    const uy = dy / d;
    ctx.strokeStyle = '#ffe27a';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.moveTo(x2 - ux * 14 + uy * 11, y2 - uy * 14 - ux * 11);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x2 - ux * 14 - uy * 11, y2 - uy * 14 + ux * 11);
    ctx.stroke();
}

function label(ctx, value, x, y) {
    ctx.fillStyle = '#f6f8fb';
    ctx.font = 'bold 19px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(value, x, y);
}

const SCENES = {
    move: {
        view: [0, 0, W, 170], width: 280,
        label: '横の矢印は移動、上の矢印はジャンプ、丸は打つ',
        cap: '横へ<b>ずらす</b>と走り、<b>上へはらう</b>と跳び、<b>たたく</b>と打ちます。',
        draw(ctx) {
            ctx.fillStyle = '#10394f';
            ctx.fillRect(0, 0, W, 170);
            arrow(ctx, 60, 80, 20, 80);
            arrow(ctx, 60, 80, 100, 80);
            label(ctx, '走る', 60, 140);
            arrow(ctx, 180, 115, 180, 30);
            label(ctx, '跳ぶ', 180, 140);
            ctx.strokeStyle = '#ffe27a';
            ctx.lineWidth = 6;
            for (const r of [14, 30]) {
                ctx.beginPath();
                ctx.arc(300, 75, r, 0, Math.PI * 2);
                ctx.stroke();
            }
            label(ctx, '打つ', 300, 140);
        }
    },
    spike: {
        view: [0, 90, W, 200], width: 280,
        label: '左の選手がネットより高く跳んで、ボールを打ち下ろしている',
        cap: 'ネットより<b>高い所</b>で打つと、強く打ち下ろせます。',
        draw(ctx) {
            drawCourt(ctx, spikeState());
            arrow(ctx, 184, 148, 232, 205);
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
    const { label: alt, cap } = SCENES[name];
    return `<span class="pic-panel" role="img" aria-label="${alt}"><canvas class="pic-canvas" data-scene="${name}" width="${w * 2}" height="${h * 2}" style="width:${w}px;aspect-ratio:${w}/${h}" aria-hidden="true"></canvas></span><span class="pic-cap">${cap}</span>`;
}

export function drawScene(name, ctx) {
    const { view: [x, y, vw, vh], width, draw } = SCENES[name];
    ctx.save();
    ctx.scale(width / vw, width / vw);
    ctx.translate(-x, -y);
    ctx.beginPath();
    ctx.rect(x, y, vw, vh);
    ctx.clip();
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
