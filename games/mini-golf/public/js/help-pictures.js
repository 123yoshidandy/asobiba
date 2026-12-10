/**
 * 遊び方の図：画面のコースと同じ部品（art.js の courseSvg・ボール・ねらいの矢印）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 * 軌道は、物理（physics.js の simulateShot）で計算した本物の動き。点数の呼び名は game.js の strokeName から出す
 *   場面：drag（引いて離す）/ power（引く長さが強さ）/ bank（壁で跳ね返る）/ sand（砂）/ water（水たまり）
 *         / slope（斜面とブースター）/ mill（風車）/ score（打数とパー）
 */

import { courseSvg, markSvg } from './art.js';
import { compileHole, simulateShot } from './physics.js';
import { strokeName, MAX_STROKES } from './game.js';

export const SCENE_NAMES = ['drag', 'power', 'bank', 'sand', 'water', 'slope', 'mill', 'score'];

const panel = (body) => `<div class="pic-panel">${body}</div>`;
const labeled = (body, note = '') => `<div class="pic-labeled">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';

// 図に使う小さなコース（実際の9ホールとは別）
const LANE = { par: 2, tee: [16, 25], cup: [84, 25], outline: 'M4 10 H96 V40 H4 Z', route: [[16, 25], [84, 25]] };
const BANK = { par: 3, tee: [16, 38], cup: [74, 38], outline: 'M4 6 H96 V44 H4 Z', islands: ['M42 20 H56 V44 H42 Z'], route: [[16, 38], [74, 38]] };
const SAND = { ...LANE, sand: ['M40 10 H62 V40 H40 Z'] };
const WATER = { ...LANE, water: ['M40 10 H62 V28 H40 Z'] };
const SLOPE = {
    par: 3, tee: [8, 25], cup: [88, 40], outline: 'M4 8 H96 V44 H4 Z',
    slopes: [{ path: 'M38 8 H66 V44 H38 Z', ax: 0, ay: 40 }],
    boosters: [{ path: 'M14 17 H26 V33 H14 Z', dx: 1, dy: 0 }],
    route: [[8, 25], [88, 40]]
};
const MILL = {
    par: 3, tee: [14, 25], cup: [86, 25], outline: 'M4 8 H96 V42 H4 Z',
    mills: [{ cx: 50, cy: 25, arms: 2, length: 12, omega: 1.3, phase: 0.6 }],
    route: [[14, 25], [86, 25]]
};

// 打った軌道（本物の物理）を、点線の道すじにする
function trace(def, start, shot, clock = 0) {
    const res = simulateShot(compileHole(def), { x: start[0], y: start[1] }, shot, clock);
    const d = res.path.reduce((acc, v, i) => (i % 2 === 0 ? `${acc}${i === 0 ? 'M' : ' L'}${v}` : `${acc} ${v}`), '');
    return { res, markup: `<path class="mg-trace" d="${d}"/>` };
}

const ball = (x, y, color = 0, current = true) => ({ color, x, y, current });

const SCENES = {
    // 引いて離す：指をボールから離れた所に置き、反対の向きへ引く
    drag: () => {
        const aim = { x: 16, y: 25, angle: 0, power: 0.55, pull: 18 };
        const finger = '<circle class="pic-finger" cx="-2" cy="25" r="3.2"/><path class="pic-finger-line" d="M-2 25 H13"/>';
        return `<div class="pic">${panel(labeled(courseSvg(LANE, { px: 200, viewBox: '-8 6 108 38', id: 'pd', balls: [ball(16, 25)], aim, extra: finger }), 'ボールを狙う向きと反対へ引く'))}${caption([
            '盤をドラッグして引き、<b>離すと</b>反対の向きに打てる',
            '矢印が、打つ向きと強さ。引く長さが強さになる'
        ])}</div>`;
    },

    // 引く長さが強さ
    power: () => {
        const one = (power, note, id) => labeled(courseSvg(LANE, { px: 86, viewBox: '4 12 70 26', id, balls: [ball(12, 25)], aim: { x: 12, y: 25, angle: 0, power } }), note);
        return `<div class="pic">${panel(`${one(0.25, '弱い', 'pp1')}${one(0.6, 'ふつう', 'pp2')}${one(1, '強い', 'pp3')}`)}${caption([
            '長く引くほど強く、遠くまで転がる',
            '下のゲージに、強さ（%）が出る'
        ])}</div>`;
    },

    // 壁で跳ね返る：ブロックを越えて、壁に当てて入れる
    bank: () => {
        const shot = { angle: -0.688, power: 0.83 };
        const t = trace(BANK, BANK.tee, shot);
        return `<div class="pic">${panel(labeled(courseSvg(BANK, { px: 210, viewBox: '0 2 100 46', id: 'pb', balls: [ball(16, 38)], extra: t.markup }), '壁に当てて回り込む'))}${caption([
            '壁にぶつかると、<b>跳ね返る</b>',
            '障害物の向こうは、壁に当てて狙う'
        ])}</div>`;
    },

    // 砂：減速する
    sand: () => {
        const t = trace(SAND, SAND.tee, { angle: 0, power: 0.62 });
        return `<div class="pic">${panel(labeled(courseSvg(SAND, { px: 210, viewBox: '0 6 100 38', id: 'ps', balls: [ball(16, 25)], extra: t.markup }), '砂の上は、急に遅くなる'))}${caption([
            '<b>砂</b>（点の模様）に入ると、ボールが強く減速する',
            '通るなら強めに。避けて回ってもよい'
        ])}</div>`;
    },

    // 水たまり：1打加えて、打った場所から
    water: () => {
        const t = trace(WATER, WATER.tee, { angle: -0.08, power: 0.62 });
        return `<div class="pic">${panel(labeled(courseSvg(WATER, { px: 150, viewBox: '0 6 100 38', id: 'pw', balls: [ball(16, 25)], extra: t.markup }), '青い波の水に入ると…') + arrow + labeled(courseSvg(WATER, { px: 80, viewBox: '0 6 100 38', id: 'pw2', balls: [ball(16, 25)] }), '+1打で元の位置'))}${caption([
            '<b>水たまり</b>（青い波）に入ると、<b>1打加えて</b>打った場所から打ち直す'
        ])}</div>`;
    },

    // 斜面とブースター
    slope: () => {
        const t = trace(SLOPE, SLOPE.tee, { angle: -0.12, power: 0.5 });
        return `<div class="pic">${panel(labeled(courseSvg(SLOPE, { px: 210, viewBox: '0 4 100 44', id: 'pl', balls: [ball(8, 25)], extra: t.markup }), 'ブースターと斜面'))}${caption([
            '<b>斜面</b>（暗い矢印）では、矢印の向きにボールが流される',
            '<b>ブースター</b>（オレンジ）を通ると、矢印の向きに加速する'
        ])}</div>`;
    },

    // 風車：羽根に当たると跳ね返る
    mill: () => {
        const t = trace(MILL, MILL.tee, { angle: 0, power: 0.6 });
        return `<div class="pic">${panel(labeled(courseSvg(MILL, { px: 210, viewBox: '0 4 100 42', id: 'pm', clock: 0, balls: [ball(14, 25)], extra: t.markup }), '羽根の向きは、打つ瞬間のまま'))}${caption([
            '<b>風車</b>の羽根は回り続ける。当たると、はじかれる',
            '羽根の動きは、打ったあとから始まる。すき間を狙う'
        ])}</div>`;
    },

    // 打数とパー
    score: () => {
        const par = 3;
        const rows = [1, 2, 3, 4].map(n => `<tr><th scope="row">${n}打</th><td>${strokeName(n, par)}</td></tr>`).join('');
        return `<div class="pic">${panel(`<table class="pic-table"><caption>パー${par}のホール</caption><tbody>${rows}</tbody></table>`)}${caption([
            '打数が少ないほうが勝ち。水たまりの<b>+1打</b>も打数に入る',
            `${MAX_STROKES}打までに入らなければ、打ち切って${MAX_STROKES}打。全員が入ったら次のホール`,
            `${markSvg(0, 16)}赤・${markSvg(1, 16)}青・${markSvg(2, 16)}黄・${markSvg(3, 16)}緑は、形でも見分けられる`
        ])}</div>`;
    }
};

export const sceneHtml = (name) => SCENES[name]();

// root の中の [data-pic] に、場面を描く
export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        const scene = SCENES[el.dataset.pic];
        if (scene) el.innerHTML = scene();
    });
}
