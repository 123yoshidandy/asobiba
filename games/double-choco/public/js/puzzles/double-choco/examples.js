/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 領域の分け方・白と灰色の数がちがう・数字と合わない・長方形でない領域・完成を見せる
 */

import { edgesOfGroups } from './logic.js';

// 4×4（マスは左上から 0〜15）。白 = 0、灰色 = 1
//   白 白 灰 灰       A A B B     A = {0, 4}            B = {1, 2, 5, 6}
//   灰 灰 白 白       A B B C     C = {3, 7}            D = {8, 9, 12, 13}
//   白 灰 灰 白       D D E E     E = {10, 11, 14, 15}
//   灰 白 白 灰       D D E E
const COLORS = [0, 0, 1, 1, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 0, 1];
const PUZZLE = { width: 4, height: 4, colors: COLORS, clues: [[0, 1], [2, 2], [13, 2]] };
const A = [0, 4];
const B = [1, 2, 5, 6];
const C = [3, 7];
const D = [8, 9, 12, 13];
const E = [10, 11, 14, 15];
// 指定した領域のふち（ほかのマスとの境目）だけを引いた状態。残りのマスは1つの領域になる
const around = (...groups) => ({ edges: edgesOfGroups(PUZZLE, [...groups, PUZZLE.colors.map((_, i) => i).filter(i => !groups.some(g => g.includes(i)))]) });

export default [
    {
        puzzle: PUZZLE, state: around(A, B), rule: 0, verdict: 'ok',
        caption: 'マスの間の線で、盤面を領域に分けます。B のように、長方形でない形でもかまいません。'
    },
    {
        puzzle: PUZZLE, state: around([0, 1, 4]), rule: 1, verdict: 'ng',
        caption: '白が2つ、灰色が1つ。白と灰色の数がちがう領域は作れません（赤くなります）。'
    },
    {
        puzzle: PUZZLE, state: around(A, B, C), rule: 1, verdict: 'ok',
        caption: '白と灰色が1つずつ、2つずつの領域は、よい分け方です。'
    },
    {
        puzzle: PUZZLE, state: around([1, 2]), rule: 2, verdict: 'ng',
        caption: '数字は、その領域の白いマスの数です。「2」のマスが白1つの領域に入るのはだめです（赤くなります）。'
    },
    {
        puzzle: PUZZLE, state: around(A, B, C, D), rule: 3, verdict: 'ok', solved: true,
        caption: 'どの領域も、白と灰色が同じ数で、数字と合えば完成です。数字のない領域もあります。'
    }
];
