/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 長方形・数字の数・数字のないモチ・角のつながり・2×2 の黒・完成を見せる
 */

import { EMPTY, WALL, DOT } from './logic.js';

// 4×4 の問題（3 と 4 のモチと、数字のない1マスのモチ）
const GRID = { width: 4, height: 4, numbers: [0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0] };

// 1行ずつの文字から状態を作る（# 黒・o 白の印・. 空き。数字のマスは . のまま）
const cellsOf = (...rows) => ({ cells: rows.join('').split('').map(ch => ({ '#': WALL, o: DOT })[ch] ?? EMPTY) });

export default [
    {
        puzzle: GRID, state: cellsOf('#o.o', '.###', '....', '....'), rule: 0, verdict: 'ok',
        caption: '数字の 3：3マスの長方形（1×3）。となりのマスは黒です。'
    },
    {
        puzzle: GRID, state: cellsOf('....', '....', '.o..', '.#o.'), rule: 0, verdict: 'ng',
        caption: '白が L の形になり、長方形にできません。'
    },
    {
        puzzle: GRID, state: cellsOf('....', '..o.', '....', '....'), rule: 1, verdict: 'ng',
        caption: '3 と 4 が同じモチに入っています。数字は1つのモチに1つまで。'
    },
    {
        puzzle: GRID, state: cellsOf('#...', 'o#..', '#...', '....'), rule: 1, verdict: 'ok',
        caption: '数字のないモチがあってもかまいません。'
    },
    {
        puzzle: GRID, state: cellsOf('#o.o', '####', '.o..', '....'), rule: 2, verdict: 'ng',
        caption: '上のモチと下のモチが、黒で切り離されています。角でつながる所が要ります。'
    },
    {
        puzzle: GRID, state: cellsOf('....', '....', '##..', '##..'), rule: 3, verdict: 'ng',
        caption: '黒が 2×2 にかたまっています。'
    },
    {
        puzzle: GRID, state: cellsOf('#o.o', 'o###', '#o.#', '#oo#'), rule: 3, verdict: 'ok', solved: true,
        caption: 'モチがすべて長方形で数字と合い、角でひとつながりになり、2×2 の黒がなければ完成です。黒は分かれていてもかまいません。'
    }
];
