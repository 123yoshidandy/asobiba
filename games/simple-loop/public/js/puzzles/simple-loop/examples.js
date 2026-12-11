/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 黒マスを避けて1周した輪（よい）・通らないマスが残った輪（だめ）・完成した盤面・輪が2つに分かれた例・線が3本出た例を見せる
 */

import { geometry, EMPTY, LINE } from './logic.js';

// マス（行, 列）の並びを、となり合うマスの間の辺の番号にする。closed なら、最後と最初もつなぐ
const edgesOf = (width, height, cells, closed = false) => {
    const geo = geometry(width, height);
    const ids = cells.map(([r, c]) => r * width + c);
    if (closed) ids.push(ids[0]);
    const edges = [];
    for (let i = 0; i + 1 < ids.length; i++) edges.push(geo.vertexEdges[ids[i]].find(edge => geo.edgeEnds[edge].includes(ids[i + 1])));
    return edges;
};

// 大きさ・黒マス（[行, 列]）・線の通るマスの並び（かたまりごと。closed なら輪）から、問題と状態を作る
const scene = (width, height, blockList, paths = [], closed = false) => {
    const lines = new Set(paths.flatMap(path => edgesOf(width, height, path, closed)));
    return {
        puzzle: { width, height, blocks: blockList.map(([r, c]) => r * width + c).sort((a, b) => a - b) },
        state: { edges: Array.from({ length: geometry(width, height).edgeCount }, (_, edge) => (lines.has(edge) ? LINE : EMPTY)) }
    };
};

// 3×3 の真ん中が黒マス：まわりの8マスを1周する
const AROUND = scene(3, 3, [[1, 1]], [[[0, 0], [0, 1], [0, 2], [1, 2], [2, 2], [2, 1], [2, 0], [1, 0]]], true);
// 4×2 のうち、左の4マスだけを1周した（右の4マスを通っていない）
const SKIPPED = scene(4, 2, [], [[[0, 0], [0, 1], [1, 1], [1, 0]]], true);
// 4×4 で上の角が黒マス：14マスすべてを通る1つの輪（この黒マスなら、輪はこの1通りだけ）
const FULL = scene(4, 4, [[0, 0], [0, 3]], [[[0, 1], [0, 2], [1, 2], [1, 3], [2, 3], [3, 3], [3, 2], [2, 2], [2, 1], [3, 1], [3, 0], [2, 0], [1, 0], [1, 1]]], true);
// 5×2 の真ん中の列が黒マス：左と右に、小さな輪が1つずつできている
const TWO_LOOPS = scene(5, 2, [[0, 2], [1, 2]], [[[0, 0], [0, 1], [1, 1], [1, 0]], [[0, 3], [0, 4], [1, 4], [1, 3]]], true);
// 3×3 の真ん中のマスから、線が3本出ている
const BRANCH = scene(3, 3, [], [[[1, 0], [1, 1], [1, 2]], [[1, 1], [0, 1]], [[1, 1], [2, 1]]]);

export default [
    {
        ...AROUND, size: [96, 96], rule: 0, verdict: 'ok', solved: true,
        caption: '真ん中の黒マスは通らず、まわりの8マスを1周します。'
    },
    {
        ...SKIPPED, size: [130, 70], rule: 1, verdict: 'ng',
        caption: '左の4マスだけで輪が閉じて（赤いマス）、右の4マスを通っていないので、だめです。黒マスでないマスは、すべて通ります。'
    },
    {
        ...FULL, size: [120, 120], rule: 2, verdict: 'ok', solved: true,
        caption: '上の角の2マスだけが黒マスです。そのほかの14マスをすべて通る、1つの輪ができました。'
    },
    {
        ...TWO_LOOPS, size: [150, 64], rule: 2, verdict: 'ng',
        caption: '輪が2つに分かれているので、だめです。輪は1つにつながります。'
    },
    {
        ...BRANCH, size: [96, 96], rule: 2, verdict: 'ng',
        caption: '真ん中のマスから線が3本出ているので、だめです。どのマスも、線は2本だけです。'
    }
];
