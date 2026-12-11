/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 完成した輪・白丸の例（よい・曲がっている・前後がどちらもまっすぐ）・黒丸の例（よい・まっすぐ通っている・となりが曲がっている）を見せる
 */

import { geometry, EMPTY, LINE, NONE, WHITE, BLACK } from './logic.js';

// マス（行, 列）の並びを、となり合うマスの間の辺の番号にする。closed なら、最後と最初もつなぐ
const edgesOf = (width, height, cells, closed = false) => {
    const geo = geometry(width, height);
    const ids = cells.map(([r, c]) => r * width + c);
    if (closed) ids.push(ids[0]);
    const edges = [];
    for (let i = 0; i + 1 < ids.length; i++) edges.push(geo.vertexEdges[ids[i]].find(edge => geo.edgeEnds[edge].includes(ids[i + 1])));
    return edges;
};

// 盤面（大きさと丸）と、線の通るマスの並び（かたまりごと）から、問題と状態を作る
const scene = (width, height, pearlAt, paths, closed = false) => {
    const pearls = new Array(width * height).fill(NONE);
    for (const [r, c, kind] of pearlAt) pearls[r * width + c] = kind;
    const lines = new Set(paths.flatMap(path => edgesOf(width, height, path, closed)));
    return {
        puzzle: { width, height, pearls },
        state: { edges: Array.from({ length: geometry(width, height).edgeCount }, (_, edge) => (lines.has(edge) ? LINE : EMPTY)) }
    };
};

// 5×5 の完成：外まわりを回って、中へ2度入り込む1つの輪（輪が通らないマスもある）
const LOOP = [[0, 0], [0, 1], [0, 2], [1, 2], [1, 3], [1, 4], [2, 4], [3, 4], [4, 4], [4, 3], [4, 2], [3, 2], [3, 1], [3, 0], [2, 0], [1, 0]];
const SOLVED = scene(5, 5, [[0, 0, BLACK], [4, 4, BLACK], [1, 3, WHITE], [3, 1, WHITE], [2, 0, WHITE]], [LOOP], true);

// 白丸：まっすぐ通り、となりのマス（先）で曲がる
const WHITE_OK = scene(3, 3, [[1, 1, WHITE]], [[[1, 0], [1, 1], [1, 2], [2, 2]]]);
// 白丸で曲がっている
const WHITE_BEND = scene(3, 3, [[1, 1, WHITE]], [[[0, 1], [1, 1], [1, 2]]]);
// 白丸の前後のマスが、どちらもまっすぐ
const WHITE_STRAIGHT = scene(5, 3, [[1, 2, WHITE]], [[[1, 0], [1, 1], [1, 2], [1, 3], [1, 4]]]);
// 黒丸：曲がり、前後の2マスをまっすぐ進む
const BLACK_OK = scene(4, 4, [[1, 1, BLACK]], [[[1, 3], [1, 2], [1, 1], [2, 1], [3, 1]]]);
// 黒丸をまっすぐ通っている
const BLACK_STRAIGHT = scene(3, 3, [[1, 1, BLACK]], [[[1, 0], [1, 1], [1, 2]]]);
// 黒丸のとなりのマスが、すぐ曲がっている
const BLACK_SHORT = scene(4, 4, [[1, 1, BLACK]], [[[2, 2], [1, 2], [1, 1], [2, 1], [3, 1]]]);

export default [
    {
        ...SOLVED, size: [120, 120], rule: 0, verdict: 'ok', solved: true,
        caption: 'すべての丸を通る、交わらず枝分かれしない1つの輪が完成です。丸のないマスは、通らなくてもかまいません。'
    },
    {
        ...WHITE_OK, size: [96, 96], rule: 1, verdict: 'ok',
        caption: '白丸はまっすぐ通ります。先のマスで曲がっているので、よい例です（手前だけ、先だけ、両方でもかまいません）。'
    },
    {
        ...WHITE_BEND, size: [96, 96], rule: 1, verdict: 'ng',
        caption: '白丸のマスで曲がっているので、だめです。'
    },
    {
        ...WHITE_STRAIGHT, size: [140, 90], rule: 1, verdict: 'ng',
        caption: '手前も先もまっすぐ進んでいるので、だめです。どちらかのマスで曲がります。'
    },
    {
        ...BLACK_OK, size: [110, 110], rule: 2, verdict: 'ok',
        caption: '黒丸はそのマスで曲がり、前後のマスでは1マスずつまっすぐ進みます。'
    },
    {
        ...BLACK_STRAIGHT, size: [96, 96], rule: 2, verdict: 'ng',
        caption: '黒丸をまっすぐ通っているので、だめです。'
    },
    {
        ...BLACK_SHORT, size: [110, 110], rule: 2, verdict: 'ng',
        caption: '黒丸のとなりのマスで、すぐ曲がっているので、だめです。'
    }
];
