/**
 * CPU の評価と読み（DOM に依存しない。時間は使わず、手の数で打ち切る＝端末の速さで手が変わらず、テストで再現できる）
 *
 * 評価：駒の「前進量」。盤の中心から見て、自分のゴールの陣へ向かう向きに、どれだけ進んだか（隣どうしの距離を1とした長さ。ゴールの先端が最大）
 *   手の価値 = 動かした駒の前進量の差。遅れている駒（全体の平均より後ろの駒）を動かす手は、少し高く見る（取り残しを防ぐ）
 * ジャンプ連鎖：駒は、飛べるだけ飛ぶ手が1手で打てる（rules.js の reachFrom）。次の手でどれだけ進めるか（連鎖のかけ橋が残るか）も評価に入れる
 */

import { CELLS, CORNERS, NEIGHBOR, JUMP, CENTER, planeOf, legalMoves } from './rules.js';
import { createRandom } from './random.js';

// 角 c の先端の向き（盤の中心から、陣の先端の穴へ向かう単位ベクトル）
const TIP_DIR = CORNERS.map((holes) => {
    let best = null;
    let far = -1;
    for (const i of holes) {
        const [x, y] = planeOf(i);
        const d = Math.hypot(x - CENTER[0], y - CENTER[1]);
        if (d > far) {
            far = d;
            best = [(x - CENTER[0]) / d, (y - CENTER[1]) / d];
        }
    }
    return best;
});

// ALONG[c][i]：穴 i の、角 c の向きへの前進量（c をゴールとする席にとっての進み具合。中心が 0、c の先端が最大）
export const ALONG = TIP_DIR.map(([ux, uy]) => Float64Array.from({ length: CELLS }, (_, i) => {
    const [x, y] = planeOf(i);
    return (x - CENTER[0]) * ux + (y - CENTER[1]) * uy;
}));

// 駒の価値：前進量に、遅れた駒ほど1歩の価値が大きくなる曲がりを付ける（取り残しを防ぐ）。駒1つの価値は、その駒の位置だけで決まる
// ＝ 手の価値（動かす前と後の価値の差）を足していくと、元の局面に戻る動きの合計は 0 になる（行ったり来たりで稼げない）
// 横にずれた駒も遅れとして数える（軸から離れた角にいる駒が、横に動く手にも価値がつく）
const LAG = 0.02;
const SIDE = 0.3;
const TOP = Math.max(...ALONG.map(a => Math.max(...a)));
export const VALUE = ALONG.map((a, c) => Float64Array.from(a, (v, i) => {
    const [x, y] = planeOf(i);
    const [ux, uy] = TIP_DIR[c];
    const side = Math.abs((x - CENTER[0]) * uy - (y - CENTER[1]) * ux);
    return v - LAG * (TOP - v) ** 2 - SIDE * side;
}));

// 1手（from → to）の価値
export const moveGain = (value, from, to) => value[to] - value[from];

const mark = new Int32Array(CELLS);
let markId = 0;
const queue = new Int16Array(CELLS);

// 席 seat（ゴールの前進量 along）が、いまの盤で打てる最も価値の高い手の価値（読みの中で、手を全部は作らずに速く出す）
export function bestGain(board, seat, value) {
    let best = -Infinity;
    for (let from = 0; from < CELLS; from++) {
        if (board[from] !== seat + 1) continue;
        const nb = NEIGHBOR[from];
        for (let d = 0; d < 6; d++) {
            const to = nb[d];
            if (to >= 0 && !board[to]) {
                const g = moveGain(value, from, to);
                if (g > best) best = g;
            }
        }
        // 飛ぶ：出発の穴は空きとして、幅優先
        board[from] = 0;
        markId++;
        let tail = 0;
        queue[tail++] = from;
        mark[from] = markId;
        for (let head = 0; head < tail; head++) {
            const at = queue[head];
            for (let d = 0; d < 6; d++) {
                const over = NEIGHBOR[at][d];
                const to = JUMP[at][d];
                if (over < 0 || to < 0 || !board[over] || board[to] || mark[to] === markId) continue;
                mark[to] = markId;
                queue[tail++] = to;
                const g = moveGain(value, from, to);
                if (g > best) best = g;
            }
        }
        board[from] = seat + 1;
    }
    return best === -Infinity ? 0 : best;
}

// 席 seat の手を、経路を作らずに数え上げる：[{ from, to, g }]（g は moveGain）
export function enumMoves(board, seat, value) {
    const list = [];
    for (let from = 0; from < CELLS; from++) {
        if (board[from] !== seat + 1) continue;
        const nb = NEIGHBOR[from];
        for (let d = 0; d < 6; d++) {
            const to = nb[d];
            if (to >= 0 && !board[to]) list.push({ from, to, g: moveGain(value, from, to) });
        }
        board[from] = 0;
        markId++;
        let tail = 0;
        queue[tail++] = from;
        mark[from] = markId;
        for (let head = 0; head < tail; head++) {
            const at = queue[head];
            for (let d = 0; d < 6; d++) {
                const over = NEIGHBOR[at][d];
                const to = JUMP[at][d];
                if (over < 0 || to < 0 || !board[over] || board[to] || mark[to] === markId) continue;
                mark[to] = markId;
                queue[tail++] = to;
                list.push({ from, to, g: moveGain(value, from, to) });
            }
        }
        board[from] = seat + 1;
    }
    return list;
}

// 自分が続けて depth 手打つとき（相手の手は入れない）の、前進量の合計の最大。各段で、価値の高い手の上位 beam 個だけを先へ進める
export function sequenceValue(board, seat, value, depth, beam, gamma = 1) {
    if (depth <= 0) return 0;
    if (depth === 1) return gamma * Math.max(0, bestGain(board, seat, value));
    const moves = enumMoves(board, seat, value);
    if (!moves.length) return 0;
    moves.sort((a, b) => b.g - a.g);
    let best = -Infinity;
    for (let k = 0; k < Math.min(beam, moves.length); k++) {
        const m = moves[k];
        const after = applyMove(board, seat, m.from, m.to);
        const v = gamma * (m.g + sequenceValue(after, seat, value, depth - 1, beam, gamma));
        if (v > best) best = v;
    }
    return best;
}

const applyMove = (board, seat, from, to) => {
    const next = Int8Array.from(board);
    next[from] = 0;
    next[to] = seat + 1;
    return next;
};

// 同じ形の繰り返しを避ける：自分の駒の並びが、最近の自分の手の途中で一度なった並びに戻る手に、罰を付ける。
// 相手の駒が動いても関係なく、自分の駒だけの並び（ハッシュ）で数える。ビューの最近の手（trail）から、今の並びを手の逆順にたどって作る
const REPEAT_PENALTY = 4;
const ZOBRIST = (() => {
    const random = createRandom(20261211);
    return Array.from({ length: CELLS }, () => Math.floor(random() * 2 ** 31));
})();

function recentShapes(board, seat, trail) {
    let h = 0;
    for (let i = 0; i < CELLS; i++) if (board[i] === seat + 1) h ^= ZOBRIST[i];
    const seen = new Set([h]);
    for (let k = trail.length - 1; k >= 0; k--) {
        const t = trail[k];
        if (t.seat !== seat) continue;
        h ^= ZOBRIST[t.to] ^ ZOBRIST[t.from];
        seen.add(h);
    }
    return { hash: h, seen: seen };
}

/**
 * 候補の手に点を付ける
 *   view：{ board, count, current, players[].goal, trail }（現在の席 current が打つ）
 *   opt：{ depth, beam, reply }  depth 手先まで、自分が続けて打つ前進量の合計を足す（beam は各段で先へ進める手の数）。
 *        reply：次の席（2人なら相手）が、この手のあとに稼げる最大の価値を、この割合で引く
 * 返り値：[{ from, to, path, jump, score }]
 */
export function analyze(view, opt = {}) {
    const seat = view.current;
    const board = Int8Array.from(view.board);
    const value = VALUE[view.players[seat].goal];
    const next = (seat + 1) % view.count;
    const nextValue = VALUE[view.players[next].goal];
    const moves = legalMoves(board, seat);
    const shapes = recentShapes(board, seat, view.trail ?? []);
    return moves.map((m) => {
        const shape = shapes.hash ^ ZOBRIST[m.from] ^ ZOBRIST[m.to];
        let score = moveGain(value, m.from, m.to) - (shapes.seen.has(shape) ? REPEAT_PENALTY : 0);
        if (opt.depth > 1 || opt.reply) {
            const after = applyMove(board, seat, m.from, m.to);
            if (opt.depth > 1) score += sequenceValue(after, seat, value, opt.depth - 1, opt.beam, opt.gamma ?? 1);
            if (opt.reply && next !== seat) score -= opt.reply * Math.max(0, bestGain(after, next, nextValue));
        }
        return { ...m, score };
    });
}
