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

import { CHO, KING, ELEPHANT, HORSE, CHARIOT, CANNON, PAWN, GUARD, CELLS, COLS, pseudoMovesFrom, inCheck, facing, pointsOf, kingSquare } from './rules.js';

export const MATE = 100000;
export const WIN = MATE - 1000;     // これより大きい（小さい）点は、勝敗が見えている
const INF = MATE * 2;
const VALUE = [0, 0, 30, 30, 50, 130, 70, 20];
const ORDER_VALUE = [0, 300, 30, 30, 50, 130, 70, 20];
const MAX_PLY = 40;

const rowOf = (sq) => Math.floor(sq / COLS);
const colOf = (sq) => sq % COLS;

// 評価：手番 side から見た点
export function evaluate(board, side) {
    const kings = [kingSquare(board, 0), kingSquare(board, 1)];
    let total = 4;   // 手番の分
    for (let sq = 0; sq < CELLS; sq++) {
        const p = board[sq];
        if (!p) continue;
        const owner = p >> 3;
        const type = p & 7;
        const r = rowOf(sq);
        const c = colOf(sq);
        const advance = owner === CHO ? 9 - r : r;
        const center = 4 - Math.abs(c - 4);
        let v = VALUE[type];
        const ek = kings[1 - owner];
        const near = ek < 0 ? 0 : Math.max(0, 9 - Math.abs(r - rowOf(ek)) - Math.abs(c - colOf(ek)));
        switch (type) {
            case PAWN:
                v += Math.min(advance, 7) * 2 + center + near;
                break;
            case HORSE:
            case ELEPHANT:
                v += center * 2 + Math.min(advance, 5) * 2 + near;
                break;
            case CHARIOT:
                v += (advance >= 5 ? 6 : 0) + near * 2;
                break;
            case CANNON:
                v += center * 2 + near;
                break;
            case GUARD:
                v += center === 4 ? 0 : 2;
                break;
            case KING:
                v += advance === 1 ? 4 : 0;
                break;
            default:
        }
        total += owner === side ? v : -v;
    }
    return total;
}

// 王の向かい合いを受けたときの、手番 side の点
function acceptScore(board, side, ply) {
    const points = pointsOf(board);
    return points[side] > points[1 - side] ? MATE - 500 - ply : -(MATE - 500 - ply);
}

const encode = (from, to) => from * 128 + to;
const fromOf = (m) => m >> 7;
const toOf = (m) => m & 127;

function generate(board, side, capturesOnly, ctx, ttMove) {
    const moves = [];
    const scores = [];
    const tmp = [];
    for (let from = 0; from < CELLS; from++) {
        const p = board[from];
        if (!p || (p >> 3) !== side) continue;
        tmp.length = 0;
        pseudoMovesFrom(board, from, tmp);
        for (const to of tmp) {
            const victim = board[to];
            if (capturesOnly && !victim) continue;
            const move = encode(from, to);
            moves.push(move);
            if (move === ttMove) scores.push(1e9);
            else if (victim) scores.push(1e6 + ORDER_VALUE[victim & 7] * 16 - (p & 7));
            else scores.push(ctx ? ctx.history[from * CELLS + to] : 0);
        }
    }
    for (let i = 1; i < moves.length; i++) {
        const m = moves[i];
        const s = scores[i];
        let j = i - 1;
        while (j >= 0 && scores[j] < s) {
            moves[j + 1] = moves[j];
            scores[j + 1] = scores[j];
            j--;
        }
        moves[j + 1] = m;
        scores[j + 1] = s;
    }
    return moves;
}

// 盤を1手進め、戻すための関数を返す
function make(board, from, to) {
    const moving = board[from];
    const taken = board[to];
    board[to] = moving;
    board[from] = 0;
    return () => {
        board[from] = moving;
        board[to] = taken;
    };
}

// 指したあとの局面が、規則として指してよい形か（自分の王が王手でなく、向かい合いを解いている）
const allowed = (board, side, mustBreak) => !inCheck(board, side) && !(mustBreak && facing(board));

function quiesce(board, side, alpha, beta, ply, ctx) {
    ctx.nodes++;
    const mustBreak = facing(board);
    const stand = mustBreak ? acceptScore(board, side, ply) : evaluate(board, side);
    if (stand >= beta) return stand;
    if (ply >= MAX_PLY) return mustBreak ? evaluate(board, side) : stand;
    // 向かい合いで点が足りないときは、受けずに指すしかないので、ふつうの評価を下限にしない
    if (stand > alpha) alpha = stand;
    if (mustBreak) return alpha;
    for (const m of generate(board, side, true, null, 0)) {
        const undo = make(board, fromOf(m), toOf(m));
        let score = null;
        if (!inCheck(board, side)) score = -quiesce(board, 1 - side, -beta, -alpha, ply + 1, ctx);
        undo();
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
    const checked = inCheck(board, side);
    const mustBreak = facing(board);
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
    for (const m of generate(board, side, false, ctx, 0)) {
        const from = fromOf(m);
        const to = toOf(m);
        const taken = board[to];
        const undo = make(board, from, to);
        let score = null;
        if (allowed(board, side, mustBreak)) {
            legal++;
            score = -search(board, 1 - side, depth - 1, -beta, -alpha, ply + 1, ctx);
        }
        undo();
        if (score === null) continue;
        if (ctx.aborted) return 0;
        if (score > best) best = score;
        if (score > alpha) alpha = score;
        if (alpha >= beta) {
            if (!taken) ctx.history[from * CELLS + to] += depth * depth;
            break;
        }
    }
    // 指せる手がない：王手なら詰み。向かい合いなら受ける。そうでなければ休む（評価だけ返す）
    if (!legal && !mustBreak) return checked ? -MATE + ply : evaluate(board, side);
    return best;
}

function rootMoves(board, side, ctx) {
    const mustBreak = facing(board);
    const list = [];
    for (const m of generate(board, side, false, ctx, 0)) {
        const undo = make(board, fromOf(m), toOf(m));
        if (allowed(board, side, mustBreak)) list.push(m);
        undo();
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
    const ctx = { nodes: 0, limit: 0, aborted: false, history: new Int32Array(CELLS * CELLS) };
    let moves = rootMoves(work, side, ctx);
    if (!moves.length) return { scored: [], depth: 0, nodes: 0 };
    const play = (m, d, alpha, beta) => {
        const undo = make(work, fromOf(m), toOf(m));
        const score = -search(work, 1 - side, d - 1, -beta, -alpha, 1, ctx);
        undo();
        return score;
    };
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
