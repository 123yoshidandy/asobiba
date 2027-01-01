/**
 * CPU の評価と読み（DOM に依存しない。時間は使わず、深さと探索する局面の数で打ち切るので、端末の速さによらず同じ手になる）
 *
 * 評価（score は手番の側から見た点。大きいほど良い）
 *   駒の価値（車130・砲70・馬50・象30・士30・卒20）と、位置（中央の筋・前進・相手の王への近さ）
 * 読み
 *   アルファベータ法（ネガマックス）。取る手を価値の高い順に、静かな手は履歴の高い順に読む。王手は1手深く読む。
 *   葉では取る手だけをさらに読む（静止探索）。王手で指せる手がなければ詰み（負け）。
 *   王が向かい合っている局面では、手番の側は「休んで受けて点で決める」ことも選べる
 */

import { CHO, HAN, KING, ELEPHANT, HORSE, CHARIOT, CANNON, PAWN, GUARD, CELLS, COLS, pseudoMovesFrom, captureTargets, attacked, pointsOf, kingSquare } from './rules.js';

export const MATE = 100000;
export const WIN = MATE - 1000;     // これより大きい（小さい）点は、勝敗が見えている
const INF = MATE * 2;
const VALUE = [0, 0, 30, 30, 50, 130, 70, 20];
const ORDER_VALUE = [0, 300, 30, 30, 50, 130, 70, 20];
const MAX_PLY = 40;

const rowOf = (sq) => Math.floor(sq / COLS);
const colOf = (sq) => sq % COLS;

// 評価は読みで何度も数えるので、駒とマスで決まる分は先に表にしておく（値はすべて整数）
const BASE = new Int16Array(16 * CELLS);          // 駒の番号×マス：駒の価値と位置の点
const NEAR_WEIGHT = [0, 0, 0, 1, 1, 2, 1, 1];     // 相手の王への近さの重み（種類ごと）
const NEAR = new Int8Array(CELLS * CELLS);        // 王のマス×マス：近さ
for (let sq = 0; sq < CELLS; sq++) {
    for (let k = 0; k < CELLS; k++) NEAR[k * CELLS + sq] = Math.max(0, 9 - Math.abs(rowOf(sq) - rowOf(k)) - Math.abs(colOf(sq) - colOf(k)));
}
for (let p = 1; p < 16; p++) {
    const type = p & 7;
    if (!type) continue;
    for (let sq = 0; sq < CELLS; sq++) {
        const advance = (p >> 3) === CHO ? 9 - rowOf(sq) : rowOf(sq);
        const center = 4 - Math.abs(colOf(sq) - 4);
        let v = VALUE[type];
        switch (type) {
            case PAWN:
                v += Math.min(advance, 7) * 2 + center;
                break;
            case HORSE:
            case ELEPHANT:
                v += center * 2 + Math.min(advance, 5) * 2;
                break;
            case CHARIOT:
                v += advance >= 5 ? 6 : 0;
                break;
            case CANNON:
                v += center * 2;
                break;
            case GUARD:
                v += center === 4 ? 0 : 2;
                break;
            case KING:
                v += advance === 1 ? 4 : 0;
                break;
            default:
        }
        BASE[p * CELLS + sq] = v;
    }
}

// 楚から見た、駒1つの点
function term(kings, p, sq) {
    const owner = p >> 3;
    const ek = kings[1 - owner];
    const v = BASE[p * CELLS + sq] + (ek < 0 ? 0 : NEAR[ek * CELLS + sq] * NEAR_WEIGHT[p & 7]);
    return owner === CHO ? v : -v;
}

// 評価：手番 side から見た点
export function evaluate(board, side) {
    const kings = [kingSquare(board, 0), kingSquare(board, 1)];
    let total = 0;
    for (let sq = 0; sq < CELLS; sq++) if (board[sq]) total += term(kings, board[sq], sq);
    return 4 + (side === CHO ? total : -total);   // 4 は手番の分
}

// ---- 読みの中で差分で持つもの ----
// occ：側ごとの駒のあるマスのビット（1側3語）。駒のないマスを見ずに、マスの小さい順に駒を回る
// score：楚から見た評価（手番の分を除く）。kings は王のマス

// from の駒が to へ動く（taken は取られる駒）。ビットの反転なので、同じ呼び出しで元に戻る
function flip(occ, moving, taken, from, to) {
    const own = (moving >> 3) * 3;
    occ[own + (from >> 5)] ^= 1 << (from & 31);
    occ[own + (to >> 5)] ^= 1 << (to & 31);
    if (taken) occ[(taken >> 3) * 3 + (to >> 5)] ^= 1 << (to & 31);
}

// 盤の全部を数え直す
function recount(board, ctx) {
    ctx.kings[0] = kingSquare(board, 0);
    ctx.kings[1] = kingSquare(board, 1);
    ctx.occ.fill(0);
    let score = 0;
    for (let sq = 0; sq < CELLS; sq++) {
        const p = board[sq];
        if (!p) continue;
        ctx.occ[(p >> 3) * 3 + (sq >> 5)] |= 1 << (sq & 31);
        score += term(ctx.kings, p, sq);
    }
    ctx.score = score;
}

// 指した後の評価の更新（board と occ は指した後）
function update(board, ctx, moving, taken, from, to) {
    const { kings } = ctx;
    if ((moving & 7) === KING || (taken & 7) === KING) {
        // 王が動くと、相手の駒の近さの点がすべて変わるので、数え直す
        kings[0] = kingSquare(board, 0);
        kings[1] = kingSquare(board, 1);
        let score = 0;
        for (let w = 0; w < 6; w++) {
            for (let m = ctx.occ[w]; m; m &= m - 1) {
                const sq = (w % 3) * 32 + 31 - Math.clz32(m & -m);
                score += term(kings, board[sq], sq);
            }
        }
        ctx.score = score;
        return;
    }
    ctx.score += term(kings, moving, to) - term(kings, moving, from) - (taken ? term(kings, taken, to) : 0);
}

const standing = (ctx, side) => 4 + (side === CHO ? ctx.score : -ctx.score);

// 両方の王が向かい合っているか（王のマスが分かっているとき）
function kingsFacing(board, kings) {
    const a = kings[HAN];
    const b = kings[CHO];
    if (a < 0 || b < 0 || colOf(a) !== colOf(b)) return false;
    for (let sq = a + COLS; sq < b; sq += COLS) if (board[sq]) return false;
    return true;
}

// 王の向かい合いを受けたときの、手番 side の点
function acceptScore(board, side, ply) {
    const points = pointsOf(board);
    return points[side] > points[1 - side] ? MATE - 500 - ply : -(MATE - 500 - ply);
}

const encode = (from, to) => from * 128 + to;
const fromOf = (m) => m >> 7;
const toOf = (m) => m & 127;

const targets = [];                    // 作業用（駒1つの動き先）
const captures = new Int16Array(32);   // 作業用（駒1つの取り先）
const MAX_MOVES = 256;
const buffers = [];                    // 読む深さごとの手の置き場（作り直さずに使い回す）

// 手を置き場に点の高い順で書く（同じ点は、作った順）
function generate(board, side, capturesOnly, ctx, ply) {
    const buffer = buffers[ply] ??= { moves: new Int32Array(MAX_MOVES), scores: new Int32Array(MAX_MOVES), count: 0 };
    const { moves, scores } = buffer;
    let count = 0;
    for (let w = 0; w < 3; w++) for (let bits = ctx.occ[side * 3 + w]; bits; bits &= bits - 1) {
        const from = w * 32 + 31 - Math.clz32(bits & -bits);
        const p = board[from];
        let found;
        let size;
        if (capturesOnly) {
            size = captureTargets(board, from, captures);
            found = captures;
        } else {
            targets.length = 0;
            found = pseudoMovesFrom(board, from, targets);
            size = found.length;
        }
        for (let k = 0; k < size; k++) {
            const to = found[k];
            const victim = board[to];
            const s = victim ? 1e6 + ORDER_VALUE[victim & 7] * 16 - (p & 7) : ctx.history[from * CELLS + to];
            let j = count++ - 1;
            while (j >= 0 && scores[j] < s) {
                moves[j + 1] = moves[j];
                scores[j + 1] = scores[j];
                j--;
            }
            moves[j + 1] = encode(from, to);
            scores[j + 1] = s;
        }
    }
    buffer.count = count;
    return buffer;
}

// 指して、自分の王が王手でなく向かい合いを解いていれば読んで点を返し、盤を戻す（指せない手は null）
// quiet は取る手だけの読み
function tryMove(board, side, from, to, depth, alpha, beta, ply, ctx, mustBreak, quiet) {
    const moving = board[from];
    const taken = board[to];
    board[to] = moving;
    board[from] = 0;
    const king = (moving & 7) === KING ? to : ctx.kings[side];
    let score = null;
    if (!attacked(board, side, king)) {
        const before = ctx.score;
        const cho = ctx.kings[CHO];
        const han = ctx.kings[HAN];
        flip(ctx.occ, moving, taken, from, to);
        update(board, ctx, moving, taken, from, to);
        if (!mustBreak || !kingsFacing(board, ctx.kings)) {
            score = quiet ? -quiesce(board, 1 - side, -beta, -alpha, ply + 1, ctx) : -search(board, 1 - side, depth - 1, -beta, -alpha, ply + 1, ctx);
        }
        flip(ctx.occ, moving, taken, from, to);
        ctx.score = before;
        ctx.kings[CHO] = cho;
        ctx.kings[HAN] = han;
    }
    board[from] = moving;
    board[to] = taken;
    return score;
}

function quiesce(board, side, alpha, beta, ply, ctx) {
    ctx.nodes++;
    const mustBreak = kingsFacing(board, ctx.kings);
    const stand = mustBreak ? acceptScore(board, side, ply) : standing(ctx, side);
    if (stand >= beta) return stand;
    if (ply >= MAX_PLY) return mustBreak ? standing(ctx, side) : stand;
    // 向かい合いで点が足りないときは、受けずに指すしかないので、ふつうの評価を下限にしない
    if (stand > alpha) alpha = stand;
    if (mustBreak) return alpha;
    const { moves, count } = generate(board, side, true, ctx, ply);
    for (let i = 0; i < count; i++) {
        const score = tryMove(board, side, fromOf(moves[i]), toOf(moves[i]), 0, alpha, beta, ply, ctx, false, true);
        if (score === null) continue;
        if (score >= beta) return score;
        if (score > alpha) alpha = score;
    }
    return alpha;
}

function search(board, side, depth, alpha, beta, ply, ctx) {
    if (ctx.limit && ctx.nodes > ctx.limit) {
        ctx.aborted = true;
        return 0;
    }
    const checked = attacked(board, side, ctx.kings[side]);
    const mustBreak = kingsFacing(board, ctx.kings);
    if (checked && ply < MAX_PLY) depth++;
    if (depth <= 0) return quiesce(board, side, alpha, beta, ply, ctx);
    ctx.nodes++;
    let best = -INF;
    if (mustBreak) {
        best = acceptScore(board, side, ply);
        if (best >= beta) return best;
        if (best > alpha) alpha = best;
    }
    let legal = 0;
    const { moves, count } = generate(board, side, false, ctx, ply);
    for (let i = 0; i < count; i++) {
        const from = fromOf(moves[i]);
        const to = toOf(moves[i]);
        const taken = board[to];
        const score = tryMove(board, side, from, to, depth, alpha, beta, ply, ctx, mustBreak, false);
        if (score === null) continue;
        legal++;
        if (ctx.aborted) return 0;
        if (score > best) best = score;
        if (score > alpha) alpha = score;
        if (alpha >= beta) {
            if (!taken) ctx.history[from * CELLS + to] += depth * depth;
            break;
        }
    }
    // 指せる手がない：王手なら詰み。向かい合いなら受ける。そうでなければ休む（評価だけ返す）
    if (!legal && !mustBreak) return checked ? -MATE + ply : standing(ctx, side);
    return best;
}

// 根（いまの局面）の、指せる手の一覧（並べ替え済み）
function rootMoves(board, side, ctx) {
    const mustBreak = kingsFacing(board, ctx.kings);
    const list = [];
    const { moves, count } = generate(board, side, false, ctx, 0);
    for (const m of moves.slice(0, count)) {
        const from = fromOf(m);
        const to = toOf(m);
        const moving = board[from];
        const taken = board[to];
        board[to] = moving;
        board[from] = 0;
        const king = (moving & 7) === KING ? to : ctx.kings[side];
        const kings = [...ctx.kings];
        kings[side] = king;
        if (!attacked(board, side, king) && !(mustBreak && kingsFacing(board, kings))) list.push(m);
        board[from] = moving;
        board[to] = taken;
    }
    return list;
}

/**
 * 局面を読む。board は変えない
 *   depth：読む深さ（nodes がなければこの深さで、すべての手に点を付ける）
 *   nodes：探索する局面の数の目安。あれば、この数に達するまで深さを増やして読む（最善手だけ正確）
 * 戻り値 { scored: [{ from, to, score }], depth, nodes }（scored は、点の高い順）
 */
export function analyze(board, side, { depth = 2, nodes = 0, maxDepth = 8 } = {}) {
    const work = [...board];
    const ctx = { nodes: 0, limit: 0, aborted: false, history: new Int32Array(CELLS * CELLS), occ: new Int32Array(6), kings: new Int8Array(2), score: 0 };
    recount(work, ctx);
    let moves = rootMoves(work, side, ctx);
    if (!moves.length) return { scored: [], depth: 0, nodes: 0 };
    // 根の手は指せると分かっているので、そのまま読む
    const play = (m, d, alpha, beta) => tryMove(work, side, fromOf(m), toOf(m), d, alpha, beta, 0, ctx, false, false);
    if (!nodes) {
        const scored = moves.map(m => ({ from: fromOf(m), to: toOf(m), score: play(m, depth, -INF, INF) }));
        scored.sort((a, b) => b.score - a.score);
        return { scored, depth, nodes: ctx.nodes };
    }
    ctx.limit = nodes;
    let result = null;
    let done = 0;
    for (let d = 1; d <= maxDepth; d++) {
        let alpha = -INF;
        let bestMove = 0;
        const scored = [];
        for (const m of moves) {
            const score = play(m, d, alpha, INF);
            if (ctx.aborted) break;
            scored.push({ from: fromOf(m), to: toOf(m), score });
            if (score > alpha) {
                alpha = score;
                bestMove = m;
            }
        }
        if (ctx.aborted) break;
        done = d;
        scored.sort((a, b) => b.score - a.score);
        result = scored;
        moves = [bestMove, ...moves.filter(m => m !== bestMove)];
        if (alpha > WIN) break;
        if (ctx.nodes > nodes * 0.3) break;
    }
    if (!result) {
        ctx.limit = 0;
        ctx.aborted = false;
        result = moves.map(m => ({ from: fromOf(m), to: toOf(m), score: play(m, 1, -INF, INF) })).sort((a, b) => b.score - a.score);
        done = 1;
    }
    return { scored: result, depth: done, nodes: ctx.nodes };
}
