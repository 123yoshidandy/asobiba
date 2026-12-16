/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 線が3本出た例・数字どおりに通った輪（よい）・国を通らない輪・数字より多く通った輪・通らないマスが分かれた例・国をまたいで通らないマスがとなり合う例・完成した盤面を見せる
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

// 国の分け方（行ごとの文字。同じ文字が同じ国）・数字（国の文字 → 数字）・線の通るマスの並び（かたまりごと。closed なら輪）から、問題と状態を作る
const scene = (rows, clueByLetter, paths = [], closed = false) => {
    const height = rows.length;
    const width = rows[0].length;
    const letters = [];
    const rooms = [...rows.join('')].map((letter) => {
        if (!letters.includes(letter)) letters.push(letter);
        return letters.indexOf(letter);
    });
    const lines = new Set(paths.flatMap(path => edgesOf(width, height, path, closed)));
    return {
        puzzle: { width, height, rooms, clues: letters.map(letter => clueByLetter[letter] ?? 0) },
        state: { edges: Array.from({ length: geometry(width, height).edgeCount }, (_, edge) => (lines.has(edge) ? LINE : EMPTY)) }
    };
};

// 4×3 の外まわりを1周する輪
const RING = [[0, 0], [0, 1], [0, 2], [0, 3], [1, 3], [2, 3], [2, 2], [2, 1], [2, 0], [1, 0]];
// 4×4 の外まわりに、左上の角を切りとった輪（通らないマスが、輪の外と中に分かれる）
const NOTCH = [[0, 1], [0, 2], [0, 3], [1, 3], [2, 3], [3, 3], [3, 2], [3, 1], [3, 0], [2, 0], [1, 0], [1, 1]];

export default [
    {
        ...scene(['AAA', 'AAA', 'AAA'], {}, [[[1, 0], [1, 1], [1, 2]], [[1, 1], [0, 1]], [[1, 1], [2, 1]]]),
        size: [96, 96], rule: 0, verdict: 'ng',
        caption: '真ん中のマスから線が3本出ているので、だめです。どのマスも、線は2本だけです（輪は枝分かれしません）。'
    },
    {
        ...scene(['AAAA', 'AAAA', 'BBBB'], { A: 6, B: 4 }, [RING], true),
        size: [130, 100], rule: 1, verdict: 'ok', solved: true,
        caption: '輪は、上の国を6マス、下の国を4マス通っていて、数字のとおりです。通らない2マスは、同じ国の中でつながっています。'
    },
    {
        ...scene(['AABB', 'AABB'], {}, [[[0, 0], [0, 1], [1, 1], [1, 0]]], true),
        size: [130, 70], rule: 1, verdict: 'ng',
        caption: '右の国を、輪が通っていないので、だめです。輪は、すべての国を通ります。'
    },
    {
        ...scene(['AAAA', 'AAAA', 'BBBB'], { A: 5, B: 4 }, [RING], true),
        size: [130, 100], rule: 1, verdict: 'ng',
        caption: '上の国の数字は 5 ですが、輪は 6 マス通っているので、だめです（赤い数字）。'
    },
    {
        ...scene(['AABB', 'AAAB', 'BAAB', 'BBBB'], { A: 3, B: 9 }, [NOTCH], true),
        size: [120, 120], rule: 2, verdict: 'ng',
        caption: '上の国で輪が通らないマスが、左上の角と真ん中の3マスに分かれているので、だめです。国の中で、通らないマスはつながります。'
    },
    {
        ...scene(['AABB', 'AABB', 'AABB'], { A: 5, B: 5 }, [RING], true),
        size: [130, 100], rule: 3, verdict: 'ng',
        caption: '真ん中の2マスは、輪が通らないマスで、別の国どうしでとなり合っているので、だめです。'
    },
    {
        puzzle: { width: 5, height: 5, rooms: [0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 2, 2, 0, 0, 0, 3, 3, 3, 0, 4, 5, 5, 6, 6], clues: [2, 2, 2, 3, 1, 0, 2] },
        state: { edges: Array.from({ length: geometry(5, 5).edgeCount }, (_, edge) => (new Set(edgesOf(5, 5, [[1, 1], [1, 2], [2, 2], [3, 2], [3, 3], [3, 4], [4, 4], [4, 3], [4, 2], [4, 1], [4, 0], [3, 0], [3, 1], [2, 1]], true)).has(edge) ? LINE : EMPTY)) },
        size: [150, 150], rule: 3, verdict: 'ok', solved: true,
        caption: '5×5 の例です。数字のある国は、その数だけ輪が通り、数字のない国（左上の大きな国）は、1マス以上通ります。通らないマスは、国ごとにまとまっています。'
    }
];
