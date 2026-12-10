/**
 * ヒント：期待値の探索で、上下左右のうちよい向きを選ぶ（DOM に触れない。乱数も使わない）
 *
 * 自分の手（4方向）と、盤への出現（空きマスのどこに 2 か 4）を交互に先読みして、末端の盤を評価する値の期待値がいちばん高い向きを選ぶ
 * 出現のマスが多いときは、等間隔に間引いて数える（結果は盤だけで決まる。同じ盤なら同じヒント）
 * 評価：空きマス・隅に大きい数・並びの単調さ・隣との差の小ささ・合体できる組
 */

import { DIRS, FOUR_RATE, slide, emptyCells } from './game.js';

const SAMPLE_CELLS = 6; // 出現を数えるマスの上限

// 盤の大きさごとに、評価に使う表（重み）を作る
const weightCache = new Map();
function snakeWeights(size) {
    if (!weightCache.has(size)) {
        // 左上の隅から蛇のように並ぶ重み。大きい数が隅から順に並ぶ形をよしとする
        const weights = new Array(size * size);
        let w = size * size;
        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                const col = r % 2 === 0 ? c : size - 1 - c;
                weights[r * size + col] = w--;
            }
        }
        weightCache.set(size, weights);
    }
    return weightCache.get(size);
}

const rank = (v) => (v ? Math.log2(v) : 0);

// 盤の評価（大きいほどよい）
export function evaluate(board, size) {
    const weights = snakeWeights(size);
    let empty = 0;
    let snake = 0;
    let smooth = 0;
    let pairs = 0;
    for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
            const i = r * size + c;
            const v = board[i];
            if (!v) { empty++; continue; }
            // 4隅のどこでもよいように、4通りの向きで最もよい重みを使うのは重いので、左上の隅を基準にする（盤を回した評価は呼び出し側で行う）
            snake += rank(v) * weights[i];
            if (c + 1 < size && board[i + 1]) {
                smooth -= Math.abs(rank(v) - rank(board[i + 1]));
                if (board[i + 1] === v) pairs++;
            }
            if (r + 1 < size && board[i + size]) {
                smooth -= Math.abs(rank(v) - rank(board[i + size]));
                if (board[i + size] === v) pairs++;
            }
        }
    }
    return empty * 24 + snake * 1.2 + smooth * 4 + pairs * 6;
}

// 盤を左右・上下に反転した4通りのうち、評価がもっともよいもの（どの隅に大きい数を寄せてもよいようにする）
function bestOrientation(board, size) {
    let best = -Infinity;
    for (let flip = 0; flip < 4; flip++) {
        const flipped = new Array(board.length);
        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                const rr = flip & 1 ? size - 1 - r : r;
                const cc = flip & 2 ? size - 1 - c : c;
                flipped[r * size + c] = board[rr * size + cc];
            }
        }
        const v = evaluate(flipped, size);
        if (v > best) best = v;
    }
    return best;
}

// 空きマスから、数える出現のマスを選ぶ（多いときは等間隔に間引く）
function sampleCells(empty) {
    if (empty.length <= SAMPLE_CELLS) return empty;
    const out = [];
    for (let k = 0; k < SAMPLE_CELLS; k++) out.push(empty[Math.floor((k * empty.length) / SAMPLE_CELLS)]);
    return out;
}

// 出現のあとの盤の期待値（depth：残りの手数）
function chance(board, size, depth) {
    const empty = emptyCells(board);
    if (!empty.length) return maxValue(board, size, depth);
    const cells = sampleCells(empty);
    let total = 0;
    for (const i of cells) {
        for (const [value, p] of [[2, 1 - FOUR_RATE], [4, FOUR_RATE]]) {
            board[i] = value;
            total += p * maxValue(board, size, depth);
            board[i] = 0;
        }
    }
    return total / cells.length;
}

// 自分の手の番：よい向きの価値（動かせなければ、とても悪い）
function maxValue(board, size, depth) {
    if (depth <= 0) return bestOrientation(board, size);
    let best = -Infinity;
    for (const dir of DIRS) {
        const result = slide(board, size, dir);
        if (!result.moved) continue;
        const v = result.gained * 0.5 + chance(result.board, size, depth - 1);
        if (v > best) best = v;
    }
    return best === -Infinity ? -1000 : best;
}

/**
 * おすすめの向きを選ぶ
 * depth：自分の手を何手先まで読むか（既定 2。1 なら速い）
 * 返り値：{ dir, scores: { <向き>: 期待値 | null（動かせない向き）} }。動かせる向きがなければ dir は null
 */
export function suggest(game, { depth = 2 } = {}) {
    const { board, size } = game;
    const scores = {};
    let bestDir = null;
    let best = -Infinity;
    for (const dir of DIRS) {
        const result = slide(board, size, dir);
        if (!result.moved) { scores[dir] = null; continue; }
        const v = result.gained * 0.5 + chance(result.board, size, depth - 1);
        scores[dir] = Math.round(v * 100) / 100;
        if (v > best) { best = v; bestDir = dir; }
    }
    return { dir: bestDir, scores };
}
