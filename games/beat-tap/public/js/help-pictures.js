/**
 * 遊び方の図：画面と同じ描画（render.js）で小さな絵を描く（docs/help-pictures.md）
 *   場面：lanes（4 つのレーン） / judge（判定） / chord（同時押し） / adjust（ずれの調整）
 */

import { COLORS, drawNote, drawShape, text } from './render.js';
import { JUDGE_LABELS, WINDOWS, LANES } from './game.js';

export const HELP_NUMBERS = { lanes: LANES };

function lanes(ctx, width, line, notes) {
    const w = width / LANES;
    for (let i = 0; i < LANES; i++) {
        ctx.strokeStyle = COLORS.lanes[i];
        ctx.lineWidth = 3;
        drawShape(ctx, i, (i + 0.5) * w, line, 15);
        ctx.stroke();
    }
    ctx.fillStyle = COLORS.line;
    ctx.fillRect(0, line - 1, width, 2);
    for (const [lane, y] of notes) drawNote(ctx, lane, (lane + 0.5) * w, y, 15);
}

const SCENES = {
    lanes: {
        w: 240, h: 150,
        cap: '曲の旋律に合わせて、音が上から落ちてきます。<b>線に重なったとき</b>に、そのレーンを押します。',
        draw(ctx) { lanes(ctx, 240, 120, [[0, 24], [2, 64], [1, 100]]); }
    },
    judge: {
        w: 290, h: 70,
        cap: `判定は <b>${JUDGE_LABELS.perfect}・${JUDGE_LABELS.good}・${JUDGE_LABELS.ok}</b> と ${JUDGE_LABELS.miss}。ぴったりは前後 ${Math.round(WINDOWS.perfect * 1000)} ミリ秒です。`,
        draw(ctx) {
            Object.entries(JUDGE_LABELS).forEach(([key, label], i) => {
                drawNote(ctx, i, 40 + i * 70, 22, 10);
                text(ctx, label, 40 + i * 70, 50, { size: 14, color: COLORS.judge[key] });
            });
        }
    },
    chord: {
        w: 240, h: 90,
        cap: '横に 2 つ並んだら、<b>2 本の指で同時に</b>押します（むずかしい）。',
        draw(ctx) { lanes(ctx, 240, 66, [[0, 28], [2, 28]]); }
    },
    adjust: {
        w: 240, h: 70,
        cap: '音が遅れて聞こえるときは、タイトルの<b>「音と指のずれを調整」</b>で、拍に合わせて押してください。',
        draw(ctx) {
            for (let i = 0; i < 4; i++) {
                text(ctx, '♪', 36 + i * 56, 22, { size: 20, color: COLORS.gold });
                drawNote(ctx, i, 46 + i * 56, 50, 9);
            }
        }
    }
};

export const SCENE_NAMES = Object.keys(SCENES);

export const sceneSize = (name) => ({ w: SCENES[name].w, h: SCENES[name].h });

export function sceneHtml(name) {
    const { w, h } = sceneSize(name);
    return `<span class="pic-panel"><canvas class="pic-canvas" data-scene="${name}" width="${w * 2}" height="${h * 2}" style="width:${w}px;aspect-ratio:${w}/${h}" aria-hidden="true"></canvas></span><span class="pic-cap">${SCENES[name].cap}</span>`;
}

export function drawScene(name, ctx) {
    const { w, h } = sceneSize(name);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, w, h);
    SCENES[name].draw(ctx);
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
    for (const el of root.querySelectorAll('[data-num]')) el.textContent = HELP_NUMBERS[el.dataset.num];
}
