/**
 * 2×2×2 の最短手順（90度を1手）
 *
 * 後ろ下左の角を動かさないことにして、U R F とその逆の6手で全部の形（3,674,160）の距離を1度だけ調べる
 * どの面を回しても、持ち方を変えれば U R F のどれかになるので、手の数は変わらない
 */

import { FACES, NORMALS, rotate, turnOf, moveOf, geometry, faceOfNormal } from './cube.js';

const GENERATORS = ['U', 'U\'', 'R', 'R\'', 'F', 'F\''];
const FIXED = [-1, -1, -1];
const CORNERS = [];
for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) if (x !== -1 || y !== -1 || z !== -1) CORNERS.push([x, y, z]);
const PERM_COUNT = 5040;
const ORI_COUNT = 729;

// 角の3面（上下の面を0番にして、右回りの順）
const facesOfCorner = ([x, y, z]) => {
    const normals = [[0, y, 0], [x, 0, 0], [0, 0, z]];
    return x * y * z > 0 ? [normals[0], normals[2], normals[1]] : normals;
};

let tables = null;

function slots() {
    const { index, keyOf } = geometry(2);
    return CORNERS.map((pos) => facesOfCorner(pos).map((normal) => index.get(keyOf(pos, normal))));
}

const rankPerm = (perm) => {
    let rank = 0;
    for (let i = 0; i < 7; i++) {
        let smaller = 0;
        for (let j = i + 1; j < 7; j++) if (perm[j] < perm[i]) smaller++;
        rank = rank * (7 - i) + smaller;
    }
    return rank;
};
const unrankPerm = (rank) => {
    const digits = [];
    for (let base = 1; base <= 7; base++) { digits.unshift(rank % base); rank = Math.floor(rank / base); }
    const rest = [0, 1, 2, 3, 4, 5, 6];
    return digits.map((d) => rest.splice(d, 1)[0]);
};
const rankOri = (ori) => ori.slice(0, 6).reduce((sum, o) => sum * 3 + o, 0);
const unrankOri = (rank) => {
    const ori = [];
    for (let i = 0; i < 6; i++) { ori.unshift(rank % 3); rank = Math.floor(rank / 3); }
    ori.push((3 - (ori.reduce((a, b) => a + b, 0) % 3)) % 3);
    return ori;
};

function build() {
    const { perms } = geometry(2);
    const places = slots();
    const where = new Map();
    places.forEach((list, slot) => list.forEach((sticker, twist) => where.set(sticker, [slot, twist])));
    // 手ごとに：新しい場所 i には、前の場所 from[i] の角が、ひねり add[i] で来る
    const turns = GENERATORS.map((move) => {
        const moved = places.map((list) => where.get(perms[move][list[0]]));
        return { from: moved.map(([slot]) => slot), add: moved.map(([, twist]) => (3 - twist) % 3) };
    });
    const permMove = turns.map(({ from }) => {
        const table = new Uint16Array(PERM_COUNT);
        for (let r = 0; r < PERM_COUNT; r++) {
            const perm = unrankPerm(r);
            table[r] = rankPerm(from.map((i) => perm[i]));
        }
        return table;
    });
    const oriMove = turns.map(({ from, add }) => {
        const table = new Uint16Array(ORI_COUNT);
        for (let r = 0; r < ORI_COUNT; r++) {
            const ori = unrankOri(r);
            table[r] = rankOri(from.map((i, to) => (ori[i] + add[to]) % 3));
        }
        return table;
    });
    const dist = new Uint8Array(PERM_COUNT * ORI_COUNT).fill(255);
    let frontier = [rankPerm([0, 1, 2, 3, 4, 5, 6]) * ORI_COUNT];
    dist[frontier[0]] = 0;
    for (let depth = 1; frontier.length; depth++) {
        const next = [];
        for (const state of frontier) {
            const p = Math.floor(state / ORI_COUNT);
            const o = state % ORI_COUNT;
            for (let m = 0; m < 6; m++) {
                const to = permMove[m][p] * ORI_COUNT + oriMove[m][o];
                if (dist[to] !== 255) continue;
                dist[to] = depth;
                next.push(to);
            }
        }
        frontier = next;
    }
    return { permMove, oriMove, dist, places };
}

const table = () => (tables ??= build());

// 持ち方を変えて、動かさない角が「後ろ下左」に正しい向きで来るようにする。戻り値：{ state, frame }
function normalize(colors) {
    const { stickers, index, keyOf } = geometry(2);
    for (const frame of ROTATIONS) {
        const turned = new Array(stickers.length);
        stickers.forEach((s, i) => { turned[index.get(keyOf(frame.map(s.pos), frame.map(s.normal)))] = colors[i]; });
        const at = (normal) => turned[index.get(keyOf(FIXED, normal))];
        // 後ろ下左の角に、D L B の色が正しい向きで入る持ち方
        if (['D', 'L', 'B'].every((f) => at(NORMALS[f]) === FACES.indexOf(f))) return { turned, frame };
    }
    return null;
}

// 立体全体の持ち方（24通り）
const ROTATIONS = (() => {
    const found = new Map();
    const queue = [[]];
    while (queue.length) {
        const steps = queue.shift();
        const map = (v) => steps.reduce((acc, axis) => rotate(acc, axis, 1), v);
        const key = JSON.stringify([map([1, 0, 0]), map([0, 1, 0])]);
        if (found.has(key)) continue;
        found.set(key, { map });
        for (const axis of [0, 1, 2]) queue.push([...steps, axis]);
    }
    return [...found.values()];
})();

function stateOf(turned) {
    const places = table().places;
    const home = CORNERS.map((pos) => facesOfCorner(pos).map((n) => FACES.indexOf(faceOfNormal(n))));
    const perm = [];
    const ori = [];
    for (const list of places) {
        const here = list.map((i) => turned[i]);
        const corner = home.findIndex((colors) => colors.every((c) => here.includes(c)));
        perm.push(corner);
        ori.push(here.indexOf(home[corner][0]));
    }
    return { p: rankPerm(perm), o: rankOri(ori) };
}

// 完成までの最短の手順（今の持ち方の手の名前で返す）
export function solve(colors) {
    const found = normalize(colors);
    if (!found) return null;
    const { permMove, oriMove, dist } = table();
    let { p, o } = stateOf(found.turned);
    const moves = [];
    while (dist[p * ORI_COUNT + o] > 0) {
        const d = dist[p * ORI_COUNT + o];
        const m = GENERATORS.findIndex((_, i) => dist[permMove[i][p] * ORI_COUNT + oriMove[i][o]] === d - 1);
        if (m < 0) return null;
        p = permMove[m][p];
        o = oriMove[m][o];
        moves.push(unframe(GENERATORS[m], found.frame));
    }
    return moves;
}

// 持ち替えた向きでの手を、元の向きの手に直す
function unframe(move, frame) {
    const { axis, side, quarter } = turnOf(move);
    const normal = [0, 1, 2].map((i) => (i === axis ? side : 0));
    for (const face of FACES) {
        if (!frame.map(NORMALS[face]).every((v, i) => v === normal[i])) continue;
        const own = turnOf(face);
        // 外から見た回る向き（時計回りかどうか）は、持ち替えても変わらない
        return moveOf(own.axis, own.side, quarter === -side ? -own.side : own.side);
    }
    return null;
}

export const distance = (colors) => solve(colors)?.length ?? null;
