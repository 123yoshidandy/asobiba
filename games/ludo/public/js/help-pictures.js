/**
 * 遊び方の図：画面の盤と同じ部品（art.js の boardSvg・駒・diceMarkup）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：board（盤の見方）/ enter（6で出す）/ move（進む）/ capture（取る）/ safe（安全なマス）/ goal（ぴったりでゴール）/ sixes（6が3回）
 */

import { boardSvg, diceMarkup, pointOf, markSvg } from './art.js';
import { GOAL, YARD, COLOR_NAMES, COLOR_MARKS } from './rules.js';

const labeled = (body, note = '') => `<div class="pic-labeled">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const one = (color, pieces) => ({ color, pieces });
const die = (value, note) => labeled(diceMarkup(value, 40), note);

const SCENES = {
    // 盤の見方：4色の陣地・出口・星・ゴール前の道・中央
    board: () => `<div class="pic">${panel(boardSvg({
        px: 150,
        players: [one(0, [YARD, 4, 12, GOAL]), one(1, [YARD, YARD, 6, 30]), one(2, [YARD, 9, 20, 52]), one(3, [YARD, YARD, YARD, 18])]
    }))}${caption([
        `<b>色ごとの陣地</b>から出て、時計まわりに1周する`,
        `${[0, 1, 2, 3].map(c => `${markSvg(c, 16)}${COLOR_NAMES[c]}＝${COLOR_MARKS[c]}`).join('　')}`,
        '色のついたマスは出口、☆は安全なマス'
    ])}</div>`,

    // 6で出す
    enter: () => `<div class="pic">${panel(
        labeled(boardSvg({ px: 118, viewBox: '0 1 7 7', players: [one(0, [YARD, YARD, YARD, YARD])], colors: [0], ghosts: [pointOf(0, 0)] }), '陣地の駒を出口へ') + arrow + die(6, '6が出たら'))}${caption([
        '<b>6</b>で、陣地の駒を1つ出口に出せる',
        '出したら、もう一度振れる'
    ])}</div>`,

    // 進む
    move: () => `<div class="pic">${panel(
        labeled(boardSvg({ px: 150, viewBox: '0 3.5 8 4', players: [one(0, [1, YARD, YARD, YARD])], colors: [0], ghosts: [pointOf(0, 5)] }), '4つ先へ') + arrow + die(4, '4が出た'))}${caption([
        '出た目の数だけ、<b>時計まわり</b>に好きな駒を進める',
        '動かせる駒が光るので、押して動かす（近い駒どうしは2回押す）'
    ])}</div>`,

    // 取る：ぴったり着くと、相手の駒は陣地へ
    capture: () => `<div class="pic">${panel(
        labeled(boardSvg({ px: 150, viewBox: '0 3.5 8 4', players: [one(0, [3, YARD, YARD, YARD]), one(1, [44, YARD, YARD, YARD])], colors: [0, 1], ghosts: [pointOf(0, 5)] }), '青の駒がいる') + die(2, '2が出た'))}${caption([
        '相手の駒がいるマスに<b>ぴったり着く</b>と、その駒は陣地に戻る',
        '陣地に戻った駒は、また6を出すまで動けない'
    ])}</div>`,

    // 安全なマス：星・出口・ゴール前の道は、取れない
    safe: () => `<div class="pic">${panel(
        labeled(boardSvg({ px: 120, viewBox: '3 0 6 5', players: [one(0, [8, YARD, YARD, YARD]), one(1, [47, YARD, YARD, YARD])], colors: [0, 1] }), '星のマスに並ぶ'))}${caption([
        '<b>星・出口・ゴール前の道</b>では、取れない',
        '同じマスに、何色でも並べる'
    ])}</div>`,

    // ぴったりでゴール
    goal: () => `<div class="pic">${panel(
        labeled(boardSvg({ px: 120, viewBox: '1 5.5 8 4', players: [one(0, [53, YARD, YARD, YARD])], colors: [0], ghosts: [pointOf(0, GOAL, 0)] }), 'あと3') +
        die(3, '3：ゴール') + die(4, '4：動けない'))}${caption([
        '<b>ぴったりの目</b>でゴールに入る',
        '大きすぎる目では、その駒は動かせない（設定で、入れるようにもできる）'
    ])}</div>`,

    // 6が3回続いたら
    sixes: () => `<div class="pic">${panel(die(6, '1回目') + arrow + die(6, '2回目') + arrow + die(6, '3回目：無効'))}${caption([
        '6が<b>3回続いたら、3回目は無効</b>で、番が移る'
    ])}</div>`
};

// root の中の [data-pic] に、場面を描く
export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        const scene = SCENES[el.dataset.pic];
        if (scene) el.innerHTML = scene();
    });
}
