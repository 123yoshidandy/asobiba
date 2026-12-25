/**
 * 遊び方の図：画面と同じ台と景品の絵（render.js）で描く
 * index.html の [data-pic] の中に描く。場面：grip（つかむ位置）/ prizes（景品と点）
 */
import { draw, drawPrize, W, H } from './render.js';
import { KINDS, createGame } from './game.js';

export const BEAR = { id: 0, kind: 'bear', x: 62, y: 30, z: 0, ox: 4, oy: 0 };
export const OFFSETS = [0, -5.4];   // 重心から腕までの横のずれ

export function sampleState(offset) {
    const state = createGame({ level: 'normal', seed: 1 });
    state.prizes = [{ ...BEAR }];
    state.claw = { ...state.claw, x: BEAR.x + BEAR.ox + offset, y: BEAR.y, z: 18, open: 1 };
    return state;
}

const canvas = (w, h, scale, data, label) => `<canvas ${data} width="${Math.round(w * scale * 2)}" height="${Math.round(h * scale * 2)}" style="width:${w * scale}px;height:${h * scale}px" role="img" aria-label="${label}"></canvas>`;

export const SCENES = {
    grip: () => `<div class="fig"><div class="fig-panel">${['○ 重心の真上', '✕ ずれている'].map((note, i) =>
        `<span class="fig-group">${canvas(W, H, 1, `data-offset="${OFFSETS[i]}"`, i ? '腕がくまの頭から横にずれている' : '腕がくまの頭の真上にある')}<span class="fig-note">${note}</span></span>`).join('')}</div>
        <div class="fig-cap">頭（重心）の真上なら落ちにくく、ずれると途中で滑り落ちます</div></div>`,
    prizes: () => `<div class="fig"><div class="fig-panel">${Object.entries(KINDS).map(([kind, k]) =>
        `<span class="fig-group">${canvas(24, 24, 2.2, `data-prize="${kind}"`, k.name)}<span class="fig-note">${k.name.replace('のぬいぐるみ', '')}<br><b>${k.points}点</b></span></span>`).join('')}</div></div>`
};

function paint(node) {
    const ctx = node.getContext('2d');
    if (!ctx) return;
    const { prize, offset } = node.dataset;
    if (prize) {
        // drawPrize は台の座標で描くので、(0,0,0) の景品が下の中央に来るようにずらす
        ctx.setTransform(4.4, 0, 0, 4.4, (12 - 4) * 4.4, (21 - (H - 6)) * 4.4);
        drawPrize(ctx, { kind: prize, x: 0, y: 0, z: 0, ox: KINDS[prize].r * 0.3, oy: 0 });
        return;
    }
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    draw(ctx, sampleState(Number(offset)));
}

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const scene = SCENES[node.dataset.pic];
        if (!scene) return;
        node.innerHTML = scene();
        node.querySelectorAll('canvas').forEach(paint);
    });
}
