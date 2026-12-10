/**
 * 遊び方の図：画面と同じ描画の部品（render.js）と、ゲームのルール（game.js・table.js）で、場面ごとの小さな絵を作って描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れ、canvas に描く
 *   場面：table / strike / bounce / goal / two
 */

import { createGame } from './game.js';
import { FP, W, H, POINTS, MALLET_SPEED, MAX_PUCK, FPS } from './table.js';
import { makeView, drawGame, COLORS } from './render.js';

const PR = 2;

function scene(game, update) {
    const g = createGame([{ name: 'A' }, { name: 'B' }], { seed: 2, points: 7 });
    g.phase = 'play';
    g.timer = 0;
    update(g);
    return g;
}

const setMallet = (g, seat, x, y) => { Object.assign(g.mallets[seat], { x: x * FP, y: y * FP, tx: x * FP, ty: y * FP }); };
const setPuck = (g, x, y) => { Object.assign(g.puck, { x: x * FP, y: y * FP, vx: 0, vy: 0 }); };

function arrow(ctx, from, to, color = '#ffb020', width = 3) {
    const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
    ctx.save();
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(from[0], from[1]); ctx.lineTo(to[0] - Math.cos(angle) * 6, to[1] - Math.sin(angle) * 6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(to[0], to[1]);
    ctx.lineTo(to[0] - 10 * Math.cos(angle - 0.45), to[1] - 10 * Math.sin(angle - 0.45));
    ctx.lineTo(to[0] - 10 * Math.cos(angle + 0.45), to[1] - 10 * Math.sin(angle + 0.45));
    ctx.closePath(); ctx.fill(); ctx.restore();
}

function label(ctx, text, x, y, color = '#fff', size = 13) {
    ctx.save(); ctx.fillStyle = color; ctx.font = `800 ${size}px "M PLUS Rounded 1c", system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y); ctx.restore();
}

// 台を描いてから、px の座標で上書きする
function paint(ctx, w, h, orient, game, over, opts = {}) {
    const view = makeView(orient, w, h, 4);
    drawGame(ctx, view, game, { dpr: PR, ...opts });
    ctx.setTransform(PR, 0, 0, PR, 0, 0);
    over?.(ctx, (x, y) => view.toScreen(x, y), view);
}

const SCENES = {
    table: {
        size: { w: 300, h: 180 },
        draw: (ctx) => paint(ctx, 300, 180, 'left0', scene(null, g => { setMallet(g, 0, 300, 880); setMallet(g, 1, 300, 130); setPuck(g, 380, 560); }), (c, to) => {
            label(c, 'あなた', ...to(300, 740), COLORS.seat[0]);
            label(c, '相手', ...to(300, 270), COLORS.seat[1]);
            arrow(c, to(300, 20), to(300, -4), COLORS.goal);
        }),
        lines: () => ['台の左右の端に、ゴールの口があります（赤い柱の間）。', `先に <b>${POINTS.join('・')}点</b> のどれか（選べます）を取った人の勝ち。`]
    },
    strike: {
        size: { w: 300, h: 180 },
        draw: (ctx) => paint(ctx, 300, 180, 'left0', scene(null, g => { setMallet(g, 0, 300, 700); setMallet(g, 1, 300, 130); setPuck(g, 300, 600); }), (c, to) => {
            arrow(c, to(300, 790), to(300, 650), '#ffb020', 4);
            arrow(c, to(300, 540), to(300, 90), '#ffb020', 7);
            label(c, '強く動かすほど速い', ...to(120, 330), '#17304f');
        }),
        lines: () => [`マレットの最高速は1フレームに <b>${Math.round(MALLET_SPEED / FP)}</b>、パックの最高速は <b>${Math.round(MAX_PUCK / FP)}</b>（台の幅は ${W}）。`]
    },
    bounce: {
        size: { w: 300, h: 180 },
        draw: (ctx) => paint(ctx, 300, 180, 'left0', scene(null, g => { setMallet(g, 0, 300, 880); setMallet(g, 1, 300, 130); setPuck(g, 560, 480); }), (c, to) => {
            arrow(c, to(520, 640), to(40, 400), '#ffb020');
            c.save(); c.setLineDash([4, 4]); c.strokeStyle = '#ffb020'; c.lineWidth = 3;
            c.beginPath(); c.moveTo(...to(90, 360)); c.lineTo(...to(45, 360)); c.stroke(); c.restore();
            label(c, '壁ではね返る', ...to(300, 500), '#17304f');
        }),
        lines: () => ['壁やゴールの柱で反射します。パックは少しずつ遅くなります（わずかな摩擦）。']
    },
    goal: {
        size: { w: 300, h: 180 },
        draw: (ctx) => paint(ctx, 300, 180, 'left0', scene(null, g => { g.scores = [2, 1]; setMallet(g, 0, 330, 780); setMallet(g, 1, 300, 130); setPuck(g, 300, 24); }), (c, to) => {
            arrow(c, to(300, 300), to(300, 40), '#ffb020', 5);
            label(c, 'ゴール！ +1', ...to(300, 190), COLORS.seat[0], 16);
        }),
        lines: () => ['ゴールに入れると1点。得点のあとは、<b>点を取られた人の側</b>にパックが置かれます。']
    },
    two: {
        size: { w: 150, h: 250 },
        draw: (ctx) => paint(ctx, 150, 250, 'up', scene(null, g => { setMallet(g, 0, 330, 820); setMallet(g, 1, 270, 190); setPuck(g, 300, 500); }), (c, to) => {
            label(c, '上の人', ...to(300, 80), COLORS.seat[1], 12);
            label(c, '下の人', ...to(300, 920), COLORS.seat[0], 12);
        }, { facing: true }),
        lines: () => ['2人で1台：端末を間に置き、画面の上と下で向かい合います。']
    }
};

export const SCENE_NAMES = Object.keys(SCENES);
export const sceneSize = (name) => SCENES[name].size;

export function drawScene(name, ctx, pixelRatio = PR) {
    ctx.save();
    ctx.scale(pixelRatio, pixelRatio);
    SCENES[name].draw(ctx);
    ctx.restore();
}

export function sceneHtml(name) {
    const { w, h } = SCENES[name].size;
    const caption = SCENES[name].lines().map(line => `<div>${line}</div>`).join('');
    return `<div class="pic"><div class="pic-panel"><canvas class="pic-canvas" data-scene="${name}" width="${w * PR}" height="${h * PR}" style="width:${w}px;height:${h}px" aria-hidden="true"></canvas></div><div class="pic-cap">${caption}</div></div>`;
}

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(slot => {
        const name = slot.dataset.pic;
        if (!SCENES[name]) return;
        slot.innerHTML = sceneHtml(name);
        const ctx = slot.querySelector('canvas').getContext('2d');
        if (ctx) drawScene(name, ctx);
    });
}

export const FRAME_RATE = FPS;
export { H };
