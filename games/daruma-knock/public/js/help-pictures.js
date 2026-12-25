/**
 * 遊び方の図：画面と同じ台の絵（render.js の draw）を描いて、必要な所を切り取る
 * index.html の [data-pic] の中に描く。場面：power（強さのめもり）/ lean（傾き）
 */
import { draw, W, H } from './render.js';
import { RULES, createGame } from './game.js';

export const LEANS = [0, 0.6];
export const NEXT = 3;

// 強さが、次の段のちょうどになる瞬間
export function sampleState(tilt = 0) {
    const state = createGame({ level: 'normal', seed: 1 });
    state.next = NEXT;
    state.tilt = tilt;
    state.held = true;
    state.charged = Math.round(RULES.normal.charge * state.blocks[NEXT]);
    return state;
}

const CROPS = {
    tower: { x: 70, y: 165, w: 200, h: 180, scale: 0.9 },
    gauge: { x: 255, y: 18, w: 40, h: 227, scale: 1 },
    lean: { x: 30, y: 348, w: 260, h: 28, scale: 1 }
};
const canvas = (crop, tilt, label) => `<canvas data-crop="${crop}" data-tilt="${tilt}" width="${CROPS[crop].w * 2}" height="${CROPS[crop].h * 2}" style="width:${CROPS[crop].w * CROPS[crop].scale}px;height:${CROPS[crop].h * CROPS[crop].scale}px" role="img" aria-label="${label}"></canvas>`;

export const SCENES = {
    power: () => `<div class="fig"><div class="fig-panel fig-nowrap">${canvas('tower', 0, '下の段を槌で打つ塔')}${canvas('gauge', 0, '強さのめもり。白い線が明るい帯の中にある')}</div>
        <div class="fig-cap">白い線が<b>明るい帯の中</b>にあるときに離します</div></div>`,
    lean: () => `<div class="fig">${['○ 真ん中の緑：崩れにくい', '✕ はしに寄る：大きく傾く'].map((text, i) =>
        `<div class="fig-panel">${canvas('lean', LEANS[i], `傾きのめもり。${i ? '印が右に寄っている' : '印が真ん中の緑にある'}`)}</div><div class="fig-cap">${text}</div>`).join('')}</div>`
};

function paint(node) {
    const source = node.ownerDocument.createElement('canvas');
    source.width = W * 2;
    source.height = H * 2;
    const from = source.getContext('2d');
    const to = node.getContext('2d');
    if (!from || !to) return;
    from.setTransform(2, 0, 0, 2, 0, 0);
    draw(from, sampleState(Number(node.dataset.tilt)));
    const { x, y, w, h } = CROPS[node.dataset.crop];
    to.drawImage(source, x * 2, y * 2, w * 2, h * 2, 0, 0, w * 2, h * 2);
}

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const scene = SCENES[node.dataset.pic];
        if (!scene) return;
        node.innerHTML = scene();
        node.querySelectorAll('canvas').forEach(paint);
    });
}
