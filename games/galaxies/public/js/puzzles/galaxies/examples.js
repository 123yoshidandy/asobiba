/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 星の領域・点対称でない領域・白丸のない領域・白丸の上を通る線・白丸が2つ入る領域・完成を見せる
 */

import { edgesOfOwners } from './logic.js';

// 4×4（マスは左上から 0〜15）。白丸は、辺の真ん中・角の点・マスの中心の3種類を入れてある
//   A A B B
//   C D B B
//   C E E E
//   C F F F
const GRID = { width: 4, height: 4, dots: [[2, 1], [6, 2], [1, 5], [3, 3], [5, 5], [5, 7]].sort((a, b) => a[1] - b[1] || a[0] - b[0]) };
const DOT_OF = { A: [2, 1], B: [6, 2], C: [1, 5], D: [3, 3], E: [5, 5], F: [5, 7] };
const index = (name) => GRID.dots.findIndex(([x, y]) => x === DOT_OF[name][0] && y === DOT_OF[name][1]);
const LAYOUT = ['AABB', 'CDBB', 'CEEE', 'CFFF'];
const FULL = Array.from({ length: 16 }, (_, cell) => index(LAYOUT[Math.floor(cell / 4)][cell % 4]));
// 領域 names だけを囲む線（ほかのマスは、1つの領域のまま）
const around = (names) => {
    const owners = FULL.map(d => (names.some(name => index(name) === d) ? d : -1));
    return { edges: edgesOfOwners(GRID, owners) };
};

const SOLUTION = { edges: edgesOfOwners(GRID, FULL) };

export default [
    {
        puzzle: GRID, state: around(['B']), rule: 0, verdict: 'ok',
        caption: 'マスの間の線で領域に分けます。この領域は、白丸を中心に180度回すと、自分に重なります。'
    },
    {
        puzzle: GRID, state: { edges: edgesOfOwners(GRID, FULL.map((d, cell) => ([0, 1, 4].includes(cell) ? 99 : -1))) }, rule: 1, verdict: 'ng',
        caption: '白丸を中心に回して重ならない形は、だめです（赤くなります）。'
    },
    {
        puzzle: GRID, state: { edges: edgesOfOwners(GRID, FULL.map((d, cell) => (cell === 15 ? 99 : -1))) }, rule: 1, verdict: 'ng',
        caption: '白丸のない領域も、作れません。'
    },
    {
        puzzle: GRID, state: around(['B', 'C']), rule: 1, verdict: 'ng',
        caption: '1つの領域に白丸が2つ以上入るのも、だめです。残りの領域に、もう線が必要です。'
    },
    {
        puzzle: GRID, state: { edges: edgesOfOwners(GRID, FULL.map((d, cell) => (cell === 0 ? 99 : -1))) }, rule: 2, verdict: 'ng',
        caption: '白丸の上を通って領域を分ける線は、引けません（白丸が赤くなります）。'
    },
    {
        puzzle: GRID, state: SOLUTION, rule: 2, verdict: 'ok', solved: true,
        caption: 'どの領域にも白丸が1つで、点対称になれば完成です。'
    }
];
