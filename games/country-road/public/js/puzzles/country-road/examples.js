/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 線が3本出た例・どの国も1回だけ通った輪（よい）・国を通らない輪・同じ国に2回入った輪・数字より多く通った輪・国をまたいで通らないマスがとなり合う例・完成した盤面を見せる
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

// 線の通るマスの並び（かたまりごと。closed なら輪）から、辺ごとの印を作る
const linesOf = (width, height, paths, closed = false) => {
    const lines = new Set(paths.flatMap(path => edgesOf(width, height, path, closed)));
    return Array.from({ length: geometry(width, height).edgeCount }, (_, edge) => (lines.has(edge) ? LINE : EMPTY));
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
    return {
        puzzle: { width, height, rooms, clues: letters.map(letter => clueByLetter[letter] ?? 0) },
        state: { edges: linesOf(width, height, paths, closed) }
    };
};

// 4×3 の外まわりを1周する輪
const RING = [[0, 0], [0, 1], [0, 2], [0, 3], [1, 3], [2, 3], [2, 2], [2, 1], [2, 0], [1, 0]];

export default [
    {
        ...scene(['AAA', 'AAA', 'BBB'], {}, [[[1, 0], [1, 1], [1, 2]], [[1, 1], [0, 1]], [[1, 1], [2, 1]]]),
        size: [96, 96], rule: 0, verdict: 'ng',
        caption: '真ん中のマスから線が3本出ているので、だめです。どのマスも、線は2本だけです（輪は枝分かれしません）。'
    },
    {
        ...scene(['AAAA', 'AAAA', 'BBBB'], { A: 6, B: 4 }, [RING], true),
        size: [130, 100], rule: 1, verdict: 'ok', solved: true,
        caption: '輪は、上の国も下の国も、入って出るのは1回だけです。通るマスの数も、6マスと4マスで、数字のとおりです。'
    },
    {
        ...scene(['AABB', 'AABB'], {}, [[[0, 0], [0, 1], [1, 1], [1, 0]]], true),
        size: [130, 70], rule: 1, verdict: 'ng',
        caption: '右の国を、輪が通っていないので、だめです。輪は、どの国も1回ずつ通ります。'
    },
    {
        ...scene(['BAAC', 'BAAC', 'BAAC'], {}, [RING], true),
        size: [130, 100], rule: 1, verdict: 'ng',
        caption: '真ん中の国を、上と下で2回通っているので、だめです。国から出たら、同じ国には戻れません。'
    },
    {
        ...scene(['AAAA', 'AAAA', 'BBBB'], { A: 5, B: 4 }, [RING], true),
        size: [130, 100], rule: 2, verdict: 'ng',
        caption: '上の国の数字は 5 ですが、輪は 6 マス通っているので、だめです（赤い数字）。'
    },
    {
        ...scene(['AABB', 'AABB', 'AABB'], { A: 5, B: 5 }, [RING], true),
        size: [130, 100], rule: 3, verdict: 'ng',
        caption: '真ん中の2マスは、どちらも輪が通らないマスで、太い線をはさんでとなり合っているので、だめです。'
    },
    {
        puzzle: { width: 5, height: 5, rooms: [0, 0, 1, 2, 3, 4, 3, 3, 3, 3, 4, 3, 3, 3, 5, 4, 6, 6, 5, 5, 4, 6, 6, 6, 5], clues: [2, 1, 0, 8, 4, 1, 5] },
        state: { edges: linesOf(5, 5, [[[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [2, 2], [2, 3], [3, 3], [4, 3], [4, 2], [3, 2], [3, 1], [4, 1], [4, 0], [3, 0], [2, 0], [1, 0]]], true) },
        size: [150, 150], rule: 3, verdict: 'ok', solved: true,
        caption: '5×5 の例です。輪は、どの国も1回だけ通ります。通らないマスどうしは、同じ国の中でだけ、となり合っています。'
    }
];
