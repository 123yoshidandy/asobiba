/**
 * 遊び方の図：画面と同じ描画（render.js の draw）で描く。足場の並びは示すためのもの
 * index.html の [data-pic] の中に描く。場面：platforms（足場の種類）/ edge（画面の端）
 */
import { W } from './game.js';
import { draw, H } from './render.js';

// 切り取る足場の高さと、人形が見えない所
const Y = 8;
const platform = (extra) => ({ id: 1, x: 50, y: Y, w: 22, kind: 'solid', ...extra });
const view = (extra) => ({ camera: 0, tick: 0, x: 50, y: -100, vy: 0, platforms: [], ...extra });

export const KINDS = [
    { key: 'solid', text: '緑：ふつう', platform: platform() },
    { key: 'moving', text: '青：左右に動く ⇔', platform: platform({ kind: 'moving', phase: 39, speed: 0 }) },
    { key: 'break', text: '茶（ひび）：1回で壊れる', platform: platform({ kind: 'break' }) },
    { key: 'spring', text: 'ばね：大きく跳ぶ', platform: platform({ spring: true }) }
];
export const EDGE = view({ x: 1, y: 14, platforms: [{ id: 1, x: 20, y: Y, w: 22, kind: 'solid' }, { id: 2, x: 80, y: Y, w: 22, kind: 'solid' }] });

export const SCENES = {
    platforms: () => `<div class="pic">${KINDS.map(({ key, text }) =>
        `<span class="pic-group"><canvas class="pic-tile" data-kind="${key}" width="208" height="112" aria-hidden="true"></canvas><span class="pic-note">${text}</span></span>`).join('')}</div>`,
    edge: () => `<div class="pic pic-column"><canvas class="pic-canvas" data-kind="edge" width="480" height="163" role="img" aria-label="左の端から出た人形が、右の端から出てくる"></canvas><span class="pic-note">← 左へ出た分は、右の端に出てきます</span></div>`
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const scene = SCENES[node.dataset.pic];
        if (scene) node.innerHTML = scene();
    });
    root.querySelectorAll('canvas[data-kind]').forEach(canvas => {
        const ctx = canvas.getContext('2d');
        const kind = KINDS.find(k => k.key === canvas.dataset.kind);
        // 足場1つは横 26、端の図は横全体を切り取る
        const [left, width, top] = kind ? [37, 26, H - 17] : [0, W, H - 32];
        const zoom = canvas.width / width;
        ctx.setTransform(zoom, 0, 0, zoom, -left * zoom, -top * zoom);
        draw(ctx, kind ? view({ platforms: [kind.platform] }) : EDGE);
    });
}
