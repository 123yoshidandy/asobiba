/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 長方形の分け方・記号と形がちがう・記号がない・十字・完成を見せる
 */

import { edgesOfRects, edgeBetween } from './logic.js';

// 4×4（マスは左上から 0〜15）。長方形は [上, 左, 下, 右]（行・列の番号で、下と右も含む）
//   A A B B
//   A A C D
//   E E C D
//   E E C D
const GRID = { width: 4, height: 4, clues: [[0, 's'], [3, 'h'], [7, 'v'], [10, 'v'], [12, 's']] };
const A = [0, 0, 1, 1];
const B = [0, 2, 0, 3];
const C = [1, 2, 3, 2];
const D = [1, 3, 3, 3];
const E = [2, 0, 3, 1];
const edgesOf = (rects) => ({ edges: edgesOfRects(GRID, rects) });

// 点（2, 2）に集まる4本の線
const CROSS = { edges: [[1, 2, 2, 2], [2, 2, 3, 2], [2, 1, 2, 2], [2, 2, 2, 3]].map(([a, b, c, d]) => edgeBetween(GRID, a, b, c, d)).sort((x, y) => x - y) };

export default [
    {
        puzzle: GRID, state: edgesOf([A, B]), rule: 0, verdict: 'ok',
        caption: 'マスの間の線で、長方形（正方形も）に分けていきます。'
    },
    {
        puzzle: GRID, state: edgesOf([[0, 0, 0, 1]]), rule: 1, verdict: 'ng',
        caption: '■ は正方形です。横長の長方形にはできません（赤くなります）。'
    },
    {
        puzzle: GRID, state: edgesOf([[1, 0, 1, 0]]), rule: 1, verdict: 'ng',
        caption: '記号のない長方形も作れません。'
    },
    {
        puzzle: GRID, state: CROSS, rule: 2, verdict: 'ng',
        caption: '4つの長方形が1点に集まる、十字の分け方はできません。'
    },
    {
        puzzle: GRID, state: edgesOf([A, B, C, D, E]), rule: 2, verdict: 'ok', solved: true,
        caption: 'どの長方形も、記号が1つで、その形になり、十字がなければ完成です。'
    }
];
