/**
 * 遊び方の図：台と同じ描画（render.js の draw・drawItem）で描く。点は game.js の KINDS と RULES から出す
 * index.html の [data-pic] の中に描く。場面：table（こぼれ口と受け皿）/ kinds（実の種類）
 */
import { W, KINDS, RULES, PUSHER } from './game.js';
import { draw, drawItem } from './render.js';

// 台の手前だけを見せる（上の端の位置）
const TOP = 62;
export const SCENE = {
    level: 'normal', tick: PUSHER.period / 2, falling: [],
    items: [['glass', 30, 78], ['acorn', 48, 92], ['glass', 58, 108], ['walnut', 40, 110], ['chestnut', 66, 90], ['glass', 3.4, 108]].map(([kind, x, y], id) => ({ id, kind, x, y }))
};
export const rows = () => Object.entries(KINDS).map(([kind, k]) => ({ kind, text: `${k.name} ${k.points}点${k.bonus ? `・玉${k.bonus}個` : ''}` }));

export const SCENES = {
    table: () => `<div class="pic pic-column"><canvas class="pic-canvas" data-scene="table" width="480" height="${(130 - TOP) * 4.8}" role="img" aria-label="台の手前。左右の黒い所がこぼれ口、いちばん下が受け皿"></canvas>
        <span class="pic-note">左右の<b>黒い所</b>（こぼれ口）は0点。いちばん下の<b>受け皿</b>まで押し出すと点</span></div>`,
    kinds: () => `<div class="pic">${rows().map(({ kind, text }) =>
        `<span class="pic-group"><canvas class="pic-item" data-item="${kind}" width="64" height="72" aria-hidden="true"></canvas><span class="pic-note">${text}</span></span>`).join('')}</div>`
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const scene = SCENES[node.dataset.pic];
        if (scene) node.innerHTML = scene();
    });
    root.querySelectorAll('canvas[data-scene]').forEach(canvas => {
        const ctx = canvas.getContext('2d');
        const zoom = canvas.width / W;
        ctx.setTransform(zoom, 0, 0, zoom, 0, -TOP * zoom);
        draw(ctx, SCENE);
    });
    root.querySelectorAll('canvas[data-item]').forEach(canvas => {
        const ctx = canvas.getContext('2d');
        ctx.setTransform(4, 0, 0, 4, 0, 0);
        drawItem(ctx, canvas.dataset.item, 8, 10, 0, 7);
    });
}
