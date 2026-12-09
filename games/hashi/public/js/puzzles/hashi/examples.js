/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 島の数字と橋の本数・多すぎる橋・交わる橋・2つに分かれた島・完成を見せる
 */

import { edgesOf, edgeBetween } from './logic.js';

// 問題（島は [マス, 数字] をマスの順に）と、かける橋（[島の番号, 島の番号, 本数]）から、状態を作る
function board(width, height, islands, bridges) {
    const puzzle = { width, height, islands };
    const state = { bridges: new Array(edgesOf(puzzle).edges.length).fill(0) };
    bridges.forEach(([a, b, count]) => { state.bridges[edgeBetween(puzzle, a, b)] = count; });
    return { puzzle, state };
}

// 5×5：島 0 が左上の 3、1 が右上の 3、2〜4 が真ん中の行の 3・3・3、5 が下の 1
const ISLANDS = [[0, 3], [4, 3], [10, 3], [12, 3], [14, 3], [22, 1]];
// 3×3 の四隅の 2
const CORNERS = [[0, 2], [2, 2], [6, 2], [8, 2]];

export default [
    {
        ...board(5, 5, ISLANDS, [[0, 1, 1], [0, 2, 2]]), size: [130, 130], rule: 0, verdict: 'ok',
        caption: '左上の島の 3：出る橋が 1本＋2本 で3本です。'
    },
    {
        ...board(5, 5, ISLANDS, [[3, 5, 2]]), size: [130, 130], rule: 0, verdict: 'ng',
        caption: '下の島は 1 なのに、2本かけているのでだめです（島が赤くなります）。'
    },
    {
        ...board(3, 3, [[1, 1], [3, 1], [5, 1], [7, 1]], [[0, 3, 1], [1, 2, 1]]), size: [96, 96], rule: 1, verdict: 'ng',
        caption: '橋どうしは交われません。'
    },
    {
        ...board(3, 3, CORNERS, [[0, 1, 2], [2, 3, 2]]), size: [96, 96], rule: 2, verdict: 'ng',
        caption: '数字は合っていても、島が2つに分かれているのでだめです。'
    },
    {
        ...board(3, 3, CORNERS, [[0, 1, 1], [2, 3, 1], [0, 2, 1], [1, 3, 1]]), size: [96, 96], rule: 2, verdict: 'ok', solved: true,
        caption: '同じ数字でも、こうすれば全部の島が1つにつながり、完成です。'
    }
];
