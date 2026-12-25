/**
 * 遊び方の図：画面と同じ魚と紙の絵（render.js）で描く
 * index.html の [data-pic] の中に描く。場面：paper（紙の傷み）/ fish（魚と点）
 */
import { draw, drawFish, W, H } from './render.js';
import { KINDS, RULES, createGame } from './game.js';

export const DAMAGES = [0, 0.8];   // 紙の傷み（破れるまでを1）

export function sampleState(damage) {
    const state = createGame({ level: 'normal', seed: 1 });
    state.fish = [{ id: 0, kind: 'red', x: 46, y: 62, vx: 1, vy: 0 }, { id: 1, kind: 'black', x: 68, y: 100, vx: -1, vy: 0 }];
    state.poi = { ...state.poi, x: 50, y: 64 };
    state.input = { ...state.input, down: true };
    state.damage = RULES.normal.paper * damage;
    return state;
}

const canvas = (w, h, scale, data, label) => `<canvas ${data} width="${w * scale * 2}" height="${h * scale * 2}" style="width:${w * scale}px;height:${h * scale}px" role="img" aria-label="${label}"></canvas>`;

export const SCENES = {
    paper: () => `<div class="fig"><div class="fig-panel">${['新しい紙', '傷んだ紙'].map((note, i) =>
        `<span class="fig-group">${canvas(W, H, 1.2, `data-damage="${DAMAGES[i]}"`, `${note}。上の棒は紙の残り`)}<span class="fig-note">${note}</span></span>`).join('')}</div>
        <div class="fig-cap">傷むほど穴が増え、上の棒が短くなります</div></div>`,
    fish: () => `<div class="fig"><div class="fig-panel">${Object.entries(KINDS).map(([kind, k]) =>
        `<span class="fig-group">${canvas(22, 14, 3, `data-fish="${kind}"`, k.name)}<span class="fig-note">${k.name}<br><b>${k.points}点</b></span></span>`).join('')}</div></div>`
};

function paint(node) {
    const ctx = node.getContext('2d');
    if (!ctx) return;
    const { fish, damage } = node.dataset;
    if (fish) {
        ctx.setTransform(6, 0, 0, 6, 0, 0);
        ctx.fillStyle = '#1d7a99';
        ctx.fillRect(0, 0, 22, 14);
        drawFish(ctx, { id: 0, kind: fish, x: 12, y: 7, vx: 1, vy: 0 });
        return;
    }
    ctx.setTransform(2.4, 0, 0, 2.4, 0, 0);
    draw(ctx, sampleState(Number(damage)));
}

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const scene = SCENES[node.dataset.pic];
        if (!scene) return;
        node.innerHTML = scene();
        node.querySelectorAll('canvas').forEach(paint);
    });
}
