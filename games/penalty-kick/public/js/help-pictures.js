/**
 * 遊び方の図：画面と同じ描画（render.js）で小さな絵を描く（docs/help-pictures.md）
 *   場面：zones（6つのコース） / marks（結果の印）
 * コースの名前と結果は、ルール（game.js）から作る
 */

import { drawPitch, GOAL, W } from './render.js';
import { createGame, applyCommand, ZONE_NAMES, ROUNDS } from './game.js';

// 3本ずつ蹴り合った局面（入った ● と、外した・止められた × の両方が出る種）
export function marksState() {
    const state = createGame({ level: 'normal', seed: 4 });
    for (const zone of [0, 1, 2, 3, 0, 2]) applyCommand(state, { type: 'pick', zone });
    return state;
}

function zones(ctx) {
    ctx.strokeStyle = '#ffcf6a';
    ctx.lineWidth = 2;
    ctx.font = '800 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ZONE_NAMES.forEach((name, z) => {
        const x = GOAL.x + (z % 3) * GOAL.w / 3;
        const y = GOAL.y + Math.floor(z / 3) * GOAL.h / 2;
        ctx.strokeRect(x + 2, y + 2, GOAL.w / 3 - 4, GOAL.h / 2 - 4);
        ctx.fillStyle = 'rgba(0, 0, 0, .65)';
        ctx.fillRect(x + 10, y + 8, GOAL.w / 3 - 20, 24);
        ctx.fillStyle = '#fff';
        ctx.fillText(name, x + GOAL.w / 6, y + 20);
    });
}

const SCENES = {
    zones: {
        view: [0, 40, W, 200], width: 270,
        label: `ゴールを横3つ、上下2段に分けた6つのコース。${ZONE_NAMES.join('・')}`,
        cap: 'コースは<b>6つ</b>。蹴るときも守るときも、1つを押します。',
        draw(ctx) {
            drawPitch(ctx, { prompt: ' ' });
            zones(ctx);
        }
    },
    marks: {
        view: [0, 370, 270, 66], width: 270,
        label: 'あなたと CPU の結果の印。丸い点は成功、×は失敗',
        cap: `入ると<b>●</b>、外すか止められると<b>×</b>。1人${ROUNDS}本ずつです。`,
        draw: (ctx) => drawPitch(ctx, { kicks: marksState().kicks, prompt: ' ' })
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
