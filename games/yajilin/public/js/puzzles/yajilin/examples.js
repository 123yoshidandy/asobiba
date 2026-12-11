/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 黒マスのとなり合い（よい・だめ）・矢印の数字（よい・黒マスが多すぎ）・完成した盤面・輪が2つに分かれた例・黒マスを線が通った例を見せる
 */

import { geometry, EMPTY, LINE, BLACK } from './logic.js';

// マス（行, 列）の並びを、となり合うマスの間の辺の番号にする。closed なら、最後と最初もつなぐ
const edgesOf = (width, height, cells, closed = false) => {
    const geo = geometry(width, height);
    const ids = cells.map(([r, c]) => r * width + c);
    if (closed) ids.push(ids[0]);
    const edges = [];
    for (let i = 0; i + 1 < ids.length; i++) edges.push(geo.vertexEdges[ids[i]].find(edge => geo.edgeEnds[edge].includes(ids[i + 1])));
    return edges;
};

// 大きさ・ヒント（[行, 列, 向き, 数字]）・黒マス（[行, 列]）・線の通るマスの並び（かたまりごと）から、問題と状態を作る
const scene = (width, height, clueList, blackList, paths = [], closed = false) => {
    const lines = new Set(paths.flatMap(path => edgesOf(width, height, path, closed)));
    const cells = new Array(width * height).fill(EMPTY);
    blackList.forEach(([r, c]) => { cells[r * width + c] = BLACK; });
    return {
        puzzle: { width, height, clues: clueList.map(([r, c, dir, n]) => [r * width + c, dir, n]).sort((a, b) => a[0] - b[0]) },
        state: { cells, edges: Array.from({ length: geometry(width, height).edgeCount }, (_, edge) => (lines.has(edge) ? LINE : EMPTY)) }
    };
};

// 5×5 の完成
const LOOP = [[0, 0], [0, 1], [1, 1], [1, 2], [1, 3], [0, 3], [0, 4], [1, 4], [2, 4], [2, 3], [3, 3], [4, 3], [4, 2], [3, 2], [2, 2], [2, 1], [2, 0], [1, 0]];
const SOLVED = scene(5, 5, [[0, 2, 2, 0], [3, 1, 0, 0], [3, 4, 0, 0], [4, 0, 0, 1]], [[3, 0], [4, 1], [4, 4]], [LOOP], true);

// 黒マスが、ななめにだけとなり合う
const DIAGONAL = scene(3, 3, [], [[0, 0], [1, 1], [2, 2]]);
// 黒マスが、横にとなり合う
const ADJACENT = scene(3, 3, [], [[1, 0], [1, 1]]);
// 矢印の先に黒マスが2つで、数字も 2
const ARROW_OK = scene(5, 2, [[0, 0, 1, 2]], [[0, 2], [0, 4]]);
// 矢印の先に黒マスが2つなのに、数字が 1
const ARROW_NG = scene(5, 2, [[0, 0, 1, 1]], [[0, 2], [0, 4]]);
// 輪が2つに分かれている（白マスはすべて通っていて、黒マスと矢印も合っている）
const TWO_LOOPS = scene(5, 2, [[0, 2, 2, 1]], [[1, 2]], [[[0, 0], [0, 1], [1, 1], [1, 0]], [[0, 3], [0, 4], [1, 4], [1, 3]]], true);
// 黒マスを、線が通っている
const LINE_ON_BLACK = scene(3, 3, [], [[1, 1]], [[[1, 0], [1, 1], [1, 2]]]);

export default [
    {
        ...DIAGONAL, size: [96, 96], rule: 0, verdict: 'ok',
        caption: '黒マスは、ななめにとなり合ってもかまいません。'
    },
    {
        ...ADJACENT, size: [96, 96], rule: 0, verdict: 'ng',
        caption: '黒マスが縦か横にとなり合っているので、だめです（赤いマス）。'
    },
    {
        ...ARROW_OK, size: [150, 64], rule: 1, verdict: 'ok',
        caption: '矢印の先（右の4マス）に黒マスが2つあります。数字の 2 と同じで、よい例です。'
    },
    {
        ...ARROW_NG, size: [150, 64], rule: 1, verdict: 'ng',
        caption: '矢印の先に黒マスが2つあるのに、数字が 1 なので、だめです。'
    },
    {
        ...SOLVED, size: [130, 130], rule: 2, verdict: 'ok', solved: true,
        caption: '黒マスとヒントのマスを避けて、すべての白マスを通る1つの輪が完成です。'
    },
    {
        ...TWO_LOOPS, size: [150, 64], rule: 2, verdict: 'ng',
        caption: '輪が2つに分かれているので、だめです。輪は1つにつながります。'
    },
    {
        ...LINE_ON_BLACK, size: [96, 96], rule: 2, verdict: 'ng',
        caption: '黒マスに線が通っているので、だめです。線は白マスだけを通ります。'
    }
];
