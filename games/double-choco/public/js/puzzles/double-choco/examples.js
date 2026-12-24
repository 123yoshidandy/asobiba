/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * ブロックの作り・白と灰色の数がちがう・形がちがう・向きがちがう同じ形・数字と合わない・完成を見せる
 */

import { edgesOfGroups } from './logic.js';

// 4×4（マスは左上から 0〜15）。白 = 0、灰色 = 1
//   白 白 灰 白       A A A B     A = {0, 1, 4（白）, 2, 5, 6（灰）}   B = {3, 7}
//   白 灰 灰 灰       A A A B     C = {8, 12（白）, 9, 10（灰）}
//   白 灰 灰 白       C C C D     D = {11, 15（白）, 13, 14（灰）}
//   白 灰 灰 白       C D D D
const COLORS = [0, 0, 1, 0, 0, 1, 1, 1, 0, 1, 1, 0, 0, 1, 1, 0];
const PUZZLE = { width: 4, height: 4, colors: COLORS, clues: [[5, 3], [10, 2]] };
const A = [0, 1, 2, 4, 5, 6];
const B = [3, 7];
const B2 = [2, 3]; // 形がちがう例で、切り離される残り
const C = [8, 9, 10, 12];
const D = [11, 13, 14, 15];
// 指定した領域のふち（ほかのマスとの境目）だけを引いた状態。残りのマスは1つの領域になる
const around = (...groups) => ({ edges: edgesOfGroups(PUZZLE, [...groups, PUZZLE.colors.map((_, i) => i).filter(i => !groups.some(g => g.includes(i)))]) });

export default [
    {
        puzzle: PUZZLE, state: around(A), rule: 0, verdict: 'ok',
        caption: '白のかたまりと灰色のかたまりが1つずつで、1つのブロックです。'
    },
    {
        puzzle: PUZZLE, state: around(C), rule: 1, verdict: 'ok',
        caption: '白は縦に2つ、灰色は横に2つ。回すと重なるので、同じ形です。ブロックは長方形でなくてかまいません。'
    },
    {
        puzzle: PUZZLE, state: around([0, 1, 4, 5, 6, 7], B2), rule: 1, verdict: 'ng',
        caption: '白も灰色も3つですが、白は曲がった形、灰色はまっすぐです。形がちがうので、だめです。'
    },
    {
        puzzle: PUZZLE, state: around([0, 1, 2]), rule: 1, verdict: 'ng',
        caption: '白が2つ、灰色が1つ。大きさがちがうので、だめです。'
    },
    {
        puzzle: PUZZLE, state: around([4, 5]), rule: 2, verdict: 'ng',
        caption: '「3」のマスは、白が3つのブロックに入ります。白が1つのブロックでは、だめです。'
    },
    {
        puzzle: PUZZLE, state: around(A, B, C, D), rule: 3, verdict: 'ok', solved: true,
        caption: 'どのブロックも、白と灰色が同じ形で、数字とも合えば完成です。'
    }
];
