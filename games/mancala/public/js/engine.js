/**
 * 探索（DOM に依存しない）
 * 種まきの結果をたどる（rules.js の applyMove と同じ決まりを、配列を作らない形にしてある）、αβ 枝刈りの先読み。続けて打てる（ストアで終わる）手は、同じ席がもう一度動く
 * 評価は、ストアの差（自分 - 相手）を主に、側に残る種の差を少しだけ足す。終わった局面は勝ち負けの大きな値
 * オワリは、取られやすい穴（1個か2個）の数も評価に足す
 * 深さは「手」の数で、続けて打つ手も1手に数える。時間は使わず、深さと局面の数で打ち切る
 */

import { legalMoves, storeOf, pitsIn, RELAY_LIMIT } from './rules.js';

export const WIN = 10000;

// 終わった局面の値（seat から見て）
const finalValue = (board, seat, pits) => {
    const diff = board[storeOf(seat, pits)] - board[storeOf(1 - seat, pits)];
    return diff === 0 ? 0 : diff > 0 ? WIN + diff : -WIN + diff;
};

// 読みの作業用。深さ（手数）ごとに、盤と手の並びを1組ずつ使い回す
const makeFrame = () => ({
    board: new Uint8Array(32),     // この手番の局面（長さは size まで使う）
    next: new Uint8Array(32),      // 1手まいた先
    probe: new Uint8Array(32),     // 手の順を決めるために、まいてみる場所
    moves: new Int8Array(16),
    ranks: new Int32Array(16)
});

// 側の穴に残る種
const side = (b, seat, pits) => {
    let sum = 0;
    for (let i = seat * (pits + 1), end = i + pits; i < end; i++) sum += b[i];
    return sum;
};

// 次に蒔かれると2個か3個になりうる穴の数（オワリ）
const weakPits = (b, seat, pits) => {
    let count = 0;
    for (let i = seat * (pits + 1), end = i + pits; i < end; i++) if (b[i] === 1 || b[i] === 2) count++;
    return count;
};

// 局面の値（seat から見て）。ストアが半分を超えれば、残りがどうでも勝ちが決まる。half：種の半分
function evaluate(board, seat, variant, pits, half) {
    const mine = board[storeOf(seat, pits)];
    const theirs = board[storeOf(1 - seat, pits)];
    if (mine > half) return WIN + mine - theirs;
    if (theirs > half) return -WIN + mine - theirs;
    const weak = variant === 'oware' ? weakPits(board, 1 - seat, pits) - weakPits(board, seat, pits) : 0;
    return 0.25 * weak + (mine - theirs) + 0.15 * (side(board, seat, pits) - side(board, 1 - seat, pits));
}

// まいた結果
const sown = { over: false, extra: false, captured: 0 };

// board の seat の穴 pit をまいて、next に書く（rules.js の applyMove と同じ盤・終わり・もう一度・取った数になる）
function sow(board, next, size, seat, pit, variant, half) {
    const pits = (size - 2) / 2;
    const mine = storeOf(seat, pits);
    const theirs = storeOf(1 - seat, pits);
    for (let i = 0; i < size; i++) next[i] = board[i];
    let hand = next[pit];
    next[pit] = 0;
    let at = pit;
    sown.captured = 0;
    sown.extra = false;
    if (variant === 'oware') {
        while (hand > 0) {
            at = (at + 1) % size;
            if (at === mine || at === theirs || at === pit) continue;
            next[at]++;
            hand--;
        }
        const first = (1 - seat) * (pits + 1);
        if (at >= first && at < first + pits) {
            let count = 0;
            let low = at + 1;
            while (low - 1 >= first && (next[low - 1] === 2 || next[low - 1] === 3)) count += next[--low];
            if (count && count < side(next, 1 - seat, pits)) {
                for (let i = low; i <= at; i++) next[i] = 0;
                next[mine] += count;
                sown.captured = count;
            }
        }
        const won = next[mine] > half;
        let stuck = false;
        if (!won) {
            // 次の人に指せる手がないか（自分の側が空なら、種が渡る手だけ）
            const hungry = side(next, seat, pits) === 0;
            stuck = true;
            for (let i = first; i < first + pits; i++) {
                if (next[i] > 0 && (!hungry || next[i] >= pits - i % (pits + 1))) {
                    stuck = false;
                    break;
                }
            }
        }
        if (stuck) {
            for (let s = 0; s < 2; s++) {
                const store = storeOf(s, pits);
                for (let i = s * (pits + 1); i < store; i++) {
                    next[store] += next[i];
                    next[i] = 0;
                }
            }
        }
        sown.over = won || stuck;
        return;
    }
    const relay = variant === 'congkak';
    let count = 0;
    let seen = null;   // 拾う直前の盤と穴。同じなら、ずっと繰り返す
    for (;;) {
        while (hand > 0) {
            at = (at + 1) % size;
            if (at === theirs) continue;
            next[at]++;
            count++;
            hand--;
        }
        if (!relay || at === mine || next[at] < 2 || count >= RELAY_LIMIT) break;
        let key = String.fromCharCode(at);
        for (let i = 0; i < size; i++) key += String.fromCharCode(next[i]);
        seen ??= new Set();
        if (seen.has(key)) break;
        seen.add(key);
        hand = next[at];
        next[at] = 0;
    }
    const own = seat * (pits + 1);
    if (at >= own && at < own + pits && next[at] === 1 && next[pits * 2 - at] > 0) {
        const from = pits * 2 - at;
        sown.captured = next[from] + 1;
        next[mine] += sown.captured;
        next[from] = 0;
        next[at] = 0;
    }
    const first = side(next, 0, pits);
    const second = side(next, 1, pits);
    sown.over = first === 0 || second === 0;
    if (sown.over) {
        for (let s = 0; s < 2; s++) {
            const rest = s === 0 ? first : second;
            if (rest > 0) {
                next[storeOf(s, pits)] += rest;
                for (let i = s * (pits + 1), end = i + pits; i < end; i++) next[i] = 0;
            }
        }
    }
    sown.extra = at === mine && !sown.over;
}

// 良さそうな手から読む（枝刈りが効く）：続けて打てる手・取れる手・ストアに近い穴。frame.moves に並べて、手の数を返す
function ordered(frame, board, size, seat, variant, half) {
    const pits = (size - 2) / 2;
    const store = storeOf(seat, pits);
    const { moves, ranks, probe } = frame;
    const base = seat * (pits + 1);
    const hungry = variant === 'oware' && side(board, 1 - seat, pits) === 0;
    let length = 0;
    for (let pit = base; pit < base + pits; pit++) {
        if (!(board[pit] > 0) || (hungry && board[pit] < pits - pit % (pits + 1))) continue;
        let rank;
        if (variant === 'oware') {
            sow(board, probe, size, seat, pit, variant, half);
            rank = sown.captured * 100 + board[pit];
        } else if (variant === 'congkak') {
            // コンカクは拾い直しで行き先が変わるので、まいた結果で順を決める
            sow(board, probe, size, seat, pit, variant, half);
            rank = (sown.extra ? 1000 : 0) + probe[store] - board[store];
        } else {
            const distance = (store - pit + size) % size;
            rank = 20 - distance;
            if (board[pit] === distance) rank += 100;
            else if (board[pit] < distance) {
                // 手前の空の穴で終わり、向かいに種があれば取れる
                const land = pit + board[pit];
                if (board[land] === 0 && board[pits * 2 - land] > 0) rank += 60 + board[pits * 2 - land];
            }
        }
        // 良い順に差し込む（同じなら、番号の小さい穴が先のまま）
        let j = length++;
        while (j > 0 && ranks[j - 1] < rank) {
            ranks[j] = ranks[j - 1];
            moves[j] = moves[j - 1];
            j--;
        }
        ranks[j] = rank;
        moves[j] = pit;
    }
    return length;
}

/**
 * 席 seat の全手を読んで、値を付ける
 * opt: { depth, maxDepth, nodeLimit, variant }。maxDepth があれば、depth から maxDepth まで深くしながら、局面の数が nodeLimit を超えるまで読む
 * 返り値: { scored: [{ pit, score }], depth, nodes }（scored は元の順＝穴の番号の小さい順）
 */
export function analyze(board, seat, opt = {}) {
    const variant = opt.variant ?? 'kalah';
    const moves = legalMoves(board, seat, variant);
    if (!moves.length) return { scored: [], depth: 0, nodes: 0 };
    const startDepth = opt.depth ?? 4;
    const maxDepth = Math.max(startDepth, opt.maxDepth ?? startDepth);
    const limit = opt.nodeLimit ?? Infinity;
    let nodes = 0;
    let aborted = false;

    const size = board.length;
    const pits = pitsIn(board);
    const half = board.reduce((sum, n) => sum + n, 0) / 2;
    const frames = Array.from({ length: maxDepth + 1 }, makeFrame);

    // mover の手番（局面は frames[ply].board）で、depth 手先まで読む。値は常に root（seat）から見た値
    const search = (ply, mover, depth, alpha, beta) => {
        const frame = frames[ply];
        const b = frame.board;
        if (++nodes > limit) {
            aborted = true;
            return evaluate(b, seat, variant, pits, half);
        }
        if (depth === 0) return evaluate(b, seat, variant, pits, half);
        const length = ordered(frame, b, size, mover, variant, half);
        const maximizing = mover === seat;
        let best = maximizing ? -Infinity : Infinity;
        const next = frames[ply + 1].board;
        for (let i = 0; i < length; i++) {
            sow(b, next, size, mover, frame.moves[i], variant, half);
            let value;
            if (sown.over) value = finalValue(next, seat, pits);
            else value = search(ply + 1, sown.extra ? mover : 1 - mover, depth - 1, alpha, beta);
            if (aborted) return value;
            if (maximizing) {
                if (value > best) best = value;
                if (best > alpha) alpha = best;
            } else {
                if (value < best) best = value;
                if (best < beta) beta = best;
            }
            if (alpha >= beta) break;
        }
        return best;
    };

    const run = (depth) => {
        let alpha = -Infinity;
        const scored = [];
        const root = frames[0];
        root.board.set(board);
        const length = ordered(root, root.board, size, seat, variant, half);
        const next = frames[1].board;
        for (let i = 0; i < length; i++) {
            const pit = root.moves[i];
            sow(root.board, next, size, seat, pit, variant, half);
            let value;
            if (sown.over) value = finalValue(next, seat, pits);
            else value = search(1, sown.extra ? seat : 1 - seat, depth - 1, -Infinity, Infinity);
            if (aborted) return null;
            scored.push({ pit, score: value });
            if (value > alpha) alpha = value;
        }
        return scored.sort((a, b) => a.pit - b.pit);
    };

    let result = null;
    let reached = 0;
    for (let depth = startDepth; depth <= maxDepth; depth++) {
        aborted = false;
        const scored = run(depth);
        if (!scored) {
            if (!result) {
                // 最初の深さで上限を超えたら、上限なしで読み直す（最低限の深さは必ず読む）
                nodes = 0;
                return analyze(board, seat, { depth: startDepth, maxDepth: startDepth, variant });
            }
            break;
        }
        result = scored;
        reached = depth;
        // 勝ち負けが決まっていれば、これ以上深く読まない
        if (scored.every(s => Math.abs(s.score) > WIN / 2) || scored.some(s => s.score > WIN / 2)) break;
    }
    return { scored: result, depth: reached, nodes };
}
