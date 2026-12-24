/**
 * 立体の形と回し方（DOM に触れない）
 *
 * ます（ステッカー）は、位置（-(n-1)〜n-1 の2刻み）と、向いている面で決まる。面の順は U R F D L B（上 右 前 下 左 後ろ）
 * 手は 'U' 'U\'' のような文字列（その面を外から見て時計回り。' は反対）
 */

export const FACES = ['U', 'R', 'F', 'D', 'L', 'B'];
export const FACE_NAMES = { U: '上', R: '右', F: '前', D: '下', L: '左', B: '後' };
export const NORMALS = { U: [0, 1, 0], R: [1, 0, 0], F: [0, 0, 1], D: [0, -1, 0], L: [-1, 0, 0], B: [0, 0, -1] };
export const MOVES = FACES.flatMap((f) => [f, `${f}'`]);
export const SIZES = [2, 3];

export const faceOfNormal = (n) => FACES.find((f) => NORMALS[f].every((v, i) => v === n[i]));
export const inverse = (move) => (move.endsWith('\'') ? move[0] : `${move}'`);

// 軸（0=x 1=y 2=z）のまわりに、右ねじの向きへ quarter×90 度
export function rotate(v, axis, quarter) {
    let [x, y, z] = v;
    for (let i = 0; i < ((quarter % 4) + 4) % 4; i++) {
        if (axis === 0) [y, z] = [-z || 0, y];
        else if (axis === 1) [x, z] = [z, -x || 0];
        else [x, y] = [-y || 0, x];
    }
    return [x, y, z];
}

// 手 → { axis, side（その面の側は +1 か -1）, quarter }
export function turnOf(move) {
    const normal = NORMALS[move[0]];
    const axis = normal.findIndex((v) => v !== 0);
    const side = normal[axis];
    return { axis, side, quarter: (move.endsWith('\'') ? 1 : -1) * side };
}
export function moveOf(axis, side, quarter) {
    const face = faceOfNormal([0, 1, 2].map((i) => (i === axis ? side : 0)));
    return quarter === -side ? face : `${face}'`;
}

const cache = new Map();
// n×n×n のます目と、手ごとの並べ替え
export function geometry(n) {
    if (cache.has(n)) return cache.get(n);
    const max = n - 1;
    const coords = Array.from({ length: n }, (_, i) => i * 2 - max);
    const stickers = [];
    for (const face of FACES) {
        const normal = NORMALS[face];
        const axis = normal.findIndex((v) => v !== 0);
        const [a, b] = [0, 1, 2].filter((i) => i !== axis);
        for (const u of coords) {
            for (const v of coords) {
                const pos = [0, 0, 0];
                pos[axis] = normal[axis] * max;
                pos[a] = u;
                pos[b] = v;
                stickers.push({ face, pos, normal });
            }
        }
    }
    const keyOf = (pos, normal) => `${pos}|${normal}`;
    const index = new Map(stickers.map((s, i) => [keyOf(s.pos, s.normal), i]));
    const perms = {};
    for (const move of MOVES) {
        const { axis, side, quarter } = turnOf(move);
        // from[i]：回したあと i の場所に来る、前の場所
        const from = stickers.map((_, i) => i);
        stickers.forEach((s, i) => {
            if (s.pos[axis] !== side * max) return;
            from[index.get(keyOf(rotate(s.pos, axis, quarter), rotate(s.normal, axis, quarter)))] = i;
        });
        perms[move] = from;
    }
    const value = { n, max, stickers, perms, index, keyOf };
    cache.set(n, value);
    return value;
}

// colors[i] は、その場所にある色（色は面の番号 0〜5）
export const solvedColors = (n) => geometry(n).stickers.map((s) => FACES.indexOf(s.face));
export const applyMove = (colors, n, move) => geometry(n).perms[move].map((i) => colors[i]);
export const applyMoves = (colors, n, moves) => moves.reduce((c, move) => applyMove(c, n, move), colors);

// どの面も1色なら完成（持つ向きは問わない）
export function isSolved(colors, n) {
    const size = n * n;
    return FACES.every((_, f) => colors.slice(f * size, (f + 1) * size).every((c) => c === colors[f * size]));
}

// 続けて打った同じ面の手をまとめる（X X' は消し、XXX は X'）
export function simplify(moves) {
    const runs = [];
    for (const move of moves) {
        const turns = move.endsWith('\'') ? 3 : 1;
        const last = runs.at(-1);
        if (last && last.face === move[0]) {
            last.turns = (last.turns + turns) % 4;
            if (!last.turns) runs.pop();
        } else runs.push({ face: move[0], turns });
    }
    return runs.flatMap(({ face, turns }) => (turns === 1 ? [face] : turns === 2 ? [face, face] : [`${face}'`]));
}
