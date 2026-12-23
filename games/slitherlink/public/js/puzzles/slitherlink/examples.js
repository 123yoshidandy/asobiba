/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 1つの輪・枝分かれ・2つの輪・数字の 3・数字の 0、解き始めの手がかり（かどの 3・となり合う 3・0 のとなりの 3 と × の印）を見せる
 */

import { geometry, EMPTY, LINE, CROSS } from './logic.js';

const geo = geometry(3, 3);

// 輪の内側のマスから、輪の線（内側と外側の境目の辺）を求める
const loopOf = (inside) => geo.edgeCells.map(cells => cells.filter(cell => inside.includes(cell)).length === 1 && (cells.length === 2 || inside.includes(cells[0])));
// 3×3 の答え：左上から右下へ、階段の形の輪（内側は 0・1・4・5・8 のマス）
const ANSWER = loopOf([0, 1, 4, 5, 8]);
const CLUES = geo.cellEdges.map(edges => edges.filter(edge => ANSWER[edge]).length);
const NUMBERED = { width: 3, height: 3, clues: CLUES };
const BLANK = { width: 3, height: 3, clues: new Array(9).fill(null) };
// 手がかりの図：数字のあるマスだけを置いた盤面
const only = (numbers) => ({ ...BLANK, clues: BLANK.clues.map((_, cell) => numbers[cell] ?? null) });
const CORNER = only({ 0: 3 });
const NEIGHBORS = only({ 3: 3, 4: 3 });
const BESIDE_ZERO = only({ 3: 0, 4: 3 });

// 線を引く辺（lines）と × の辺（crosses）から状態を作る
const stateOf = (lines, crosses = []) => ({
    edges: geo.edgeCells.map((_, edge) => (lines.includes(edge) ? LINE : crosses.includes(edge) ? CROSS : EMPTY))
});
const edgesOf = (flags) => flags.flatMap((on, edge) => (on ? [edge] : []));
const SIZE = [110, 110];

export default [
    {
        puzzle: NUMBERED, state: stateOf(edgesOf(ANSWER)), size: SIZE, rule: 0, verdict: 'ok', solved: true,
        caption: '点と点を結んで、交わらず、枝分かれしない1つの輪を作ると完成です。'
    },
    {
        puzzle: BLANK, state: stateOf([...edgesOf(loopOf([0, 1])), geo.cellEdges[4][3]]), size: SIZE, rule: 0, verdict: 'ng',
        caption: '1つの点から3本の線が出る枝分かれは、だめです。'
    },
    {
        puzzle: BLANK, state: stateOf([...edgesOf(loopOf([0])), ...edgesOf(loopOf([8]))]), size: SIZE, rule: 0, verdict: 'ng',
        caption: '輪が2つに分かれるのも、だめです。輪は1つだけ。'
    },
    {
        puzzle: NUMBERED, state: stateOf(geo.cellEdges[0].filter(edge => ANSWER[edge])), size: SIZE, rule: 1, verdict: 'ok',
        caption: '左上の 3：まわり4辺のうち、3辺に線を引きます。'
    },
    {
        puzzle: NUMBERED, state: stateOf([geo.cellEdges[6][0]]), size: SIZE, rule: 1, verdict: 'ng',
        caption: '左下の 0 のまわりに線を引いたので、だめです（数字が赤くなります）。'
    },
    {
        puzzle: CORNER, state: stateOf([geo.cellEdges[0][0], geo.cellEdges[0][3]]), size: SIZE, rule: 3,
        caption: 'かどの 3：かどの外側の2辺には、必ず線が入ります。'
    },
    {
        puzzle: NEIGHBORS, state: stateOf([geo.cellEdges[3][3], geo.cellEdges[3][1], geo.cellEdges[4][1]]), size: SIZE, rule: 3,
        caption: 'となり合う 3 と 3：間の辺と、両側の平行な辺に線が入ります。'
    },
    {
        puzzle: BESIDE_ZERO,
        state: stateOf([geo.cellEdges[4][0], geo.cellEdges[4][1], geo.cellEdges[4][2]], geo.cellEdges[3]), size: SIZE, rule: 3,
        caption: '0 のとなりの 3：0 のまわりは × なので、3 の残りの3辺に線が入ります。'
    }
];
