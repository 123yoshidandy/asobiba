/**
 * 遊び方の図：画面と同じレーンの描画（render.js の drawScene）と得点表（scoreboard.js）を、場面ごとに描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れ、canvas に描く
 *   場面：lane / aim / power / strike / spare / score / tenth
 * 点の数え方の数字は、scoring.js の計算から出す（遊び方の文の数字と食い違わない）
 */

import { PIN_LAYOUT, STAND, LYING, ABSENT, ALL_STANDING, ALL_NINE, NINE_LAYOUT, RED_PIN, ballPath, solveAngle, listOf } from './physics.js';
import { drawScene, pinsFromMask } from './render.js';
import { scoreGame, scoreNineGame } from './scoring.js';
import { scoreTableHtml, playerFromScore } from './scoreboard.js';

const W = 190;
const H = 128;

// 立っているピンの印から、場面のピン（倒れたものは、寝かせて少しずらす）。fallen：寝かせるピンの印
function pins(standing, fallen = 0) {
    const up = listOf(standing);
    const down = listOf(fallen);
    return PIN_LAYOUT.map((spot, i) => {
        if (up[i]) return { x: spot.x, y: spot.y, state: STAND, angle: 0 };
        if (down[i]) return { x: spot.x + 0.07 * Math.sin(i * 2.3), y: spot.y + 0.1 * Math.cos(i * 1.7), state: LYING, angle: i * 1.3 + 0.4 };
        return { x: spot.x, y: spot.y, state: ABSENT, angle: 0 };
    });
}

// ボールの道筋：x から、ひねり hook で、1番ピンの位置の target を通る
function path(x, hook, target, power = 0.7) {
    const angle = solveAngle({ x, hook, power, target });
    return ballPath({ params: { x, angle, power, hook }, every: 0.5 }).points;
}

const FALLEN_ALL = ALL_STANDING;

// 場面：scenes（canvas に描く場面の配列）と、html（説明）。canvas は html の中の <canvas data-i="番号"> に描く
const SCENES = {
    lane: () => ({
        scenes: [{ t: 0, ball: { x: 0.12, y: 0 }, pins: pins(ALL_STANDING), aim: { path: path(0.12, 0, 0.076), ghost: null } }],
        html: (c) => `<div class="pic"><div class="pic-panel">${c(0)}<span class="pic-note">手前のボール → 奥のピン10本</span></div>
            <div class="pic-cap">ピンは、手前から<b>1</b>・<b>2 3</b>・<b>4 5 6</b>・<b>7 8 9 10</b> の三角形です</div></div>`
    }),
    aim: () => ({
        scenes: [{ t: 0, ball: { x: 0.38, y: 0 }, pins: pins(ALL_STANDING), aim: { path: path(0.38, 0.6, 0.076), ghost: path(0.38, 0, 0.076) } }],
        html: (c) => `<div class="pic"><div class="pic-panel">${c(0)}<span class="pic-note">実線の道：ひねりあり／点の道：まっすぐ</span></div>
            <div class="pic-cap">右から入れて、ひねりで<b>ポケット</b>（1番と3番の間）へ</div></div>`
    }),
    power: () => ({
        scenes: [],
        html: () => `<div class="pic"><div class="pic-panel"><div class="pic-gauge" aria-hidden="true"><i style="width:72%"></i><b>強さ</b></div><span class="pic-note">押し続ける → はなす</span></div>
            <div class="pic-cap">ゲージは<b>伸びたり縮んだり</b>します。ちょうどよいところで、はなします</div></div>`
    }),
    strike: () => ({
        scenes: [{ t: 1, ball: null, pins: pins(0, FALLEN_ALL) }],
        html: (c) => {
            const s = scoreGame([10, 7, 2]);
            return `<div class="pic"><div class="pic-panel">${c(0)}<span class="pic-note">1投目で10本 → <b>X</b></span></div>
                <div class="pic-cap">10 + 次の2投（7 + 2）＝ <b>${s.frames[0].score}点</b></div></div>`;
        }
    }),
    spare: () => ({
        scenes: [
            { t: 1, ball: null, pins: pins((1 << 6) | (1 << 9), ALL_STANDING & ~((1 << 6) | (1 << 9))) },
            { t: 1, ball: null, pins: pins(0, ALL_STANDING) }
        ],
        html: (c) => {
            const s = scoreGame([8, 2, 5]);
            return `<div class="pic"><div class="pic-panel">${c(0)}<span class="pic-note">1投目：残り2本</span></div><span class="pic-arrow" aria-hidden="true">→</span>
                <div class="pic-panel">${c(1)}<span class="pic-note">2投目：全部 <b>/</b></span></div>
                <div class="pic-cap">10 + 次の1投（5）＝ <b>${s.frames[0].score}点</b></div></div>`;
        }
    }),
    ninepin: () => ({
        scenes: [
            { t: 1, ball: null, pins: pinsFromMask(ALL_NINE, [], 'nine') },
            { t: 1, ball: null, pins: pinsFromMask(1 << RED_PIN, [], 'nine') }
        ],
        html: (c) => `<div class="pic"><div class="pic-panel">${c(0)}<span class="pic-note">${NINE_LAYOUT.length}本のひし形</span></div>
            <div class="pic-panel">${c(1)}<span class="pic-note">赤だけ残し → <b>${scoreNineGame([12]).total}点</b></span></div></div>`
    }),
    score: () => ({
        scenes: [],
        html: () => {
            const rolls = [10, 7, 3, 9, 0];
            const table = scoreTableHtml([playerFromScore('例', scoreGame(rolls))]);
            return `<div class="pic"><div class="score" role="table" aria-label="得点の例">${table}</div>
                <div class="pic-cap">1：X ＝ 10 + 7 + 3 ＝ <b>20</b><br>2：7 / ＝ 10 + 9 ＝ <b>19</b>（合計 39）<br>3：9 - ＝ <b>9</b>（合計 48）</div></div>`;
        }
    }),
    tenth: () => ({
        scenes: [],
        html: () => {
            const table = scoreTableHtml([playerFromScore('満点', scoreGame(Array(12).fill(10)))]);
            return `<div class="pic"><div class="score" role="table" aria-label="パーフェクトの得点表">${table}</div>
                <div class="pic-cap">10フレーム目は <b>X X X</b>（3投）。全部ストライクで <b>300点</b></div></div>`;
        }
    })
};

function paint(canvas, scene) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawScene(ctx, W, H, scene);
}

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        const make = SCENES[el.dataset.pic];
        if (!make) return;
        const { scenes, html } = make();
        el.innerHTML = html((i) => `<canvas data-i="${i}" width="${W}" height="${H}" aria-hidden="true"></canvas>`);
        el.querySelectorAll('canvas[data-i]').forEach(canvas => paint(canvas, scenes[Number(canvas.dataset.i)]));
    });
}

export const SCENE_NAMES = Object.keys(SCENES);
