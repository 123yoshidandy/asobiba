/** 遊び方の図（正方形の影で示す） */
import { KINDS, polygon, outline, packPoint } from './logic.js';
import PROBLEMS from './problems.js';

const square = PROBLEMS.hard.find(p => p.id === 'square');
const answer = square.s.map(([r, f, x, y]) => [x, 0, y, 0, r, f, 1]);
const loops = outline(answer.map((p, i) => polygon(KINDS[i], p))).map(loop => loop.map(packPoint));
const puzzle = { id: 'square', loops, seams: [] };
const off = [0, 0, 0, 0, 0, 0, 0];
const only = (keep, change = {}) => ({ p: answer.map((p, i) => change[i] ?? (keep.includes(i) ? p : off)) });
// 板を横か縦にずらす
const moved = (i, dx, dy) => { const p = [...answer[i]]; p[0] += dx; p[2] += dy; return p; };

export default [
    { puzzle, state: only([0, 1, 2, 3, 4, 5, 6]), caption: '7枚で影をすき間なく埋めれば、クリアです。', verdict: 'ok', rule: 1, solved: true },
    { puzzle, state: only([0], { 1: moved(0, 2, 2) }), caption: '板どうしは、重ねられません。', verdict: 'ng', rule: 3 },
    { puzzle, state: only([], { 0: moved(0, -4, 0) }), caption: '影からはみ出しては、いけません。', verdict: 'ng', rule: 1 },
    { puzzle, state: only([0, 1]), caption: '大きい三角から場所を決めると、考えやすくなります。', rule: 2 }
];
