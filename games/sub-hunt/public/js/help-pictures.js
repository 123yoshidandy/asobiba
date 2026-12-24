/**
 * 遊び方の図：小さな海の盤で、調べ方の答えを見せる（docs/help-pictures.md）
 *   場面：goal / sonar / bearing / charge / move / shade
 */

import { answerOf, destinations, stepBelief, beliefOf } from './rules.js';

const SIZE = 5;

// marks：{ 升目: 文字 }、classes：{ 升目: クラス }
const sea = (marks = {}, classes = {}) => `<span class="mini-sea" aria-hidden="true">${Array.from({ length: SIZE * SIZE }, (_, cell) =>
    `<i class="${classes[cell] ?? ''}">${marks[cell] ?? ''}</i>`).join('')}</span>`;
const pic = (board, lines) => `<div class="pic">${board}<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div></div>`;

const all = Array.from({ length: SIZE * SIZE }, (_, cell) => cell);
const classesFor = (test, cls) => Object.fromEntries(all.filter(test).map(cell => [cell, cls]));

const SCENES = {
    goal: () => pic(sea({ 8: '艦' }, { 8: 'sub' }), ['海のどこかにいる潜水艦を、音を手がかりに探し当てます']),
    sonar: () => {
        const query = { kind: 'sonar', cell: 12 };
        const answer = answerOf(SIZE, query, 8);
        return pic(sea({ 12: answer }, classesFor(cell => answerOf(SIZE, query, cell) === answer, 'ring')),
            [`ソナー：真ん中で <b>${answer}</b> なら、潜水艦は点線の輪の上`]);
    },
    bearing: () => pic(sea({ 12: '→' }, classesFor(cell => answerOf(SIZE, { kind: 'bearing', cell: 12, axis: 'x' }, cell) === 'E', 'cand')),
        ['方位（左右）：<b>→</b> なら、調べた列より右にいる']),
    charge: () => pic(sea({ 12: '近' }, classesFor(cell => answerOf(SIZE, { kind: 'charge', cell: 12 }, cell) === 'near', 'cand')),
        ['爆雷：当たれば見つけた。外れでも、すぐ隣なら「近」']),
    move: () => pic(sea({ 12: '艦' }, { 12: 'sub', ...Object.fromEntries(destinations(SIZE, 12).map(d => [d.cell, 'dest'])) }),
        ['対戦の潜水艦は、まっすぐ1〜2マス動く', '探す側に分かるのは<b>方角だけ</b>']),
    shade: () => {
        const history = [{ kind: 'sonar', cell: 6, answer: 1 }];
        const p = stepBelief(SIZE, beliefOf(SIZE, history), { kind: 'move', dir: 'E' });
        return pic(sea({}, classesFor(cell => p[cell] > 0, 'cand')), ['候補の表示：いままでの音と方角に合う升目を、斜線で塗ります']);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
