/**
 * 遊び方の図：画面と同じ描画（render.js）で小さな絵を描く（docs/help-pictures.md）
 *   場面：field（盤の見方） / shield（盾と2種類の弾）
 */

import { drawField } from './render.js';
import { createGame, W, H, LINE, CANNON_Y } from './game.js';

// 図の局面：始まりの盤
export const fieldState = () => createGame({ level: 'normal', seed: 1 });

// 図の局面：左の盾の上に敵の弾、右に撃ち上げた自分の弾
export function shieldState() {
    const state = fieldState();
    state.x = 112;
    state.bombs = [{ x: 62, y: 358 }];
    state.bullets = [{ x: 112, y: 394 }];
    return state;
}

const SCENES = {
    field: {
        view: [0, 0, W, H], width: 180,
        label: '盤の絵。上に敵の隊列、下の方に赤い点線、その下に緑の盾が3つ、いちばん下に砲台',
        cap: `上が敵の隊列、下が<b>盾</b>と<b>砲台</b>。隊列が<b>赤い点線</b>まで下りると負けです。`,
        draw: (ctx) => drawField(ctx, fieldState(), { blink: false })
    },
    shield: {
        view: [0, LINE - 52, 180, CANNON_Y - LINE + 72], width: 240,
        label: '盾の上に、ぎざぎざの敵の弾が落ちてくる。右では砲台からまっすぐな自分の弾が上がる',
        cap: '<b>ぎざぎざ</b>が敵の弾、<b>まっすぐな棒</b>が自分の弾。盾はどちらが当たってもくずれます。',
        draw: (ctx) => drawField(ctx, shieldState(), { blink: false })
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
