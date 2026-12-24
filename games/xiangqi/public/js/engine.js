/**
 * CPU の評価と読み（DOM に依存しない。時間は使わず、深さと探索する局面の数で打ち切るので、端末の速さによらず同じ手になる）
 *
 * 評価（score は手番の側から見た点。大きいほど良い）
 *   駒の価値（兵10・仕/相20・馬40・炮45・車90。兵は河を渡ると増える）と、位置（中央の筋・前進・相手の将に近い攻め駒）
 * 読み
 *   アルファベータ法（ネガマックス）。取る手を価値の高い順に、静かな手は履歴の高い順に読む。王手は1手深く読む。
 *   葉では取る手だけをさらに読む（静止探索）。動ける手がなければ詰み（負け）
 */

import { RED, KING, ADVISOR, ELEPHANT, HORSE, ROOK, CANNON, PAWN, CELLS, COLS, pseudoMovesFrom, inCheck } from './rules.js';

export const MATE = 100000;
export const WIN = MATE - 1000;     // これより大きい（小さい）点は、詰みが見えている
const INF = MATE * 2;
const VALUE = [0, 0, 20, 20, 40, 90, 45, 10];  // 駒の種類ごとの価値（将は取られないので 0）
const ORDER_VALUE = [0, 100, 20, 20, 40, 90, 45, 10]; // 取る手の並べ替え用（将も大きく）
const MAX_PLY = 40;

const rowOf = (sq) => Math.floor(sq / COLS);
const colOf = (sq) => sq % COLS;

// 評価：手番 side から見た点。ctx は伏せ駒の読み（裏の駒と、読みの中で裏から動いた駒は、期待値だけで数える）
export function evaluate(board, side, ctx = null) {
    const kings = [-1, -1];
    for (const sq of [3, 4, 5, 12, 13, 14, 21, 22, 23, 66, 67, 68, 75, 76, 77, 84, 85, 86]) {
        if ((board[sq] & 7) === KING) kings[board[sq] >> 3] = sq;
    }
    let total = 6;   // 手番の分
    for (let sq = 0; sq < CELLS; sq++) {
        const p = board[sq];
        if (!p) continue;
        const owner = p >> 3;
        const type = p & 7;
        const r = rowOf(sq);
        const c = colOf(sq);
        const advance = owner === RED ? 9 - r : r;   // 自分の側の端から何行進んだか（0〜9）
        const center = 4 - Math.abs(c - 4);           // 中央の筋ほど大きい（0〜4）
        let v = VALUE[type];
        const ek = kings[1 - owner];
        const near = ek < 0 ? 0 : Math.max(0, 8 - Math.abs(r - rowOf(ek)) - Math.abs(c - colOf(ek)));
        if (ctx?.hidden) {
            if (ctx.hidden[sq] || ctx.frozen[sq]) {
                total += owner === side ? ctx.expected[owner] : -ctx.expected[owner];
                continue;
            }
            if (type === ADVISOR || type === ELEPHANT) v += 6 + near * 2;   // 表の仕・相は、どこへでも行ける
        }
        switch (type) {
            case PAWN:
                if (advance < 5) v += (advance - 3) * 3;
                else if (advance === 9) v += 2;
                else v += 14 + (advance - 5) * 4 + center * 2;
                v += near * 2;
                break;
            case HORSE:
                v += center * 3 + (advance >= 3 && advance <= 7 ? 3 : 0) + near * 2;
                break;
            case ROOK:
                v += (advance >= 5 ? 5 : 0) + near;
                break;
            case CANNON:
                v += center * 2 + near * 2;
                break;
            case ADVISOR:
            case ELEPHANT:
                v += center === 4 ? 2 : 0;
                break;
            default:
        }
        total += owner === side ? v : -v;
    }
    return total;
}

// 手は from * 128 + to の整数で持つ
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
        if (ctx?.frozen?.[from]) continue;   // 裏から動いた駒は、中身が分からないので先は読まない
        tmp.length = 0;
        pseudoMovesFrom(board, from, tmp, ctx?.hidden ?? null);
        for (const to of tmp) {
            const victim = board[to];
            if (capturesOnly && !victim) continue;
            const move = encode(from, to);
            moves.push(move);
            // 並べ替えの点：前の反復の最善手 > 取る手（価値の高い駒を、安い駒で） > 履歴の高い静かな手
            if (move === ttMove) scores.push(1e9);
            else if (victim) scores.push(1e6 + ORDER_VALUE[victim & 7] * 16 - (p & 7));
            else scores.push(ctx ? ctx.history[from * CELLS + to] : 0);
        }
    }
    // 点の高い順（安定な挿入ソート。手の数は高々 100 ほど）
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

// 盤を1手進め、戻すための関数を返す（伏せ駒の印も動かす）
function make(board, from, to, ctx) {
    const moving = board[from];
    const taken = board[to];
    board[to] = moving;
    board[from] = 0;
    const { hidden, frozen } = ctx;
    if (!hidden) {
        return () => {
            board[from] = moving;
            board[to] = taken;
        };
    }
    const before = [hidden[from], hidden[to], frozen[from], frozen[to]];
    frozen[to] = hidden[from] || frozen[from];
    frozen[from] = hidden[from] = hidden[to] = 0;
    return () => {
        board[from] = moving;
        board[to] = taken;
        [hidden[from], hidden[to], frozen[from], frozen[to]] = before;
    };
}

function quiesce(board, side, alpha, beta, ply, ctx) {
    ctx.nodes++;
    const stand = evaluate(board, side, ctx);
    if (stand >= beta) return stand;
    if (ply >= MAX_PLY) return stand;
    if (stand > alpha) alpha = stand;
    for (const m of generate(board, side, true, ctx.hidden ? ctx : null, 0)) {
        const undo = make(board, fromOf(m), toOf(m), ctx);
        let score;
        if (inCheck(board, side, Boolean(ctx.hidden))) score = null;
        else score = -quiesce(board, 1 - side, -beta, -alpha, ply + 1, ctx);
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
    const checked = inCheck(board, side, Boolean(ctx.hidden));
    if (checked && ply < MAX_PLY) depth++;   // 王手は1手深く読む
    if (depth <= 0) return quiesce(board, side, alpha, beta, ply, ctx);
    ctx.nodes++;
    let best = -INF;
    let legal = 0;
    for (const m of generate(board, side, false, ctx, 0)) {
        const from = fromOf(m);
        const to = toOf(m);
        const taken = board[to];
        const undo = make(board, from, to, ctx);
        let score = null;
        if (!inCheck(board, side, Boolean(ctx.hidden))) {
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
    if (!legal) return -MATE + ply;   // 動ける手がない（詰み・ステイルメイトは負け）
    return best;
}

// 根（いまの局面）の、指せる手の一覧（並べ替え済み）
function rootMoves(board, side, ctx, first) {
    const list = [];
    for (const m of generate(board, side, false, ctx, first)) {
        const undo = make(board, fromOf(m), toOf(m), ctx);
        if (!inCheck(board, side, Boolean(ctx.hidden))) list.push(m);
        undo();
    }
    return list;
}

/**
 * 局面を読む。board は変えない
 *   depth：読む深さ（nodes がなければこの深さで、すべての手に点を付ける）
 *   nodes：探索する局面の数の目安。あれば、この数に達するまで深さを増やして読む（最善手だけ正確）
 *   maxDepth：nodes を使うときの、深さの上限
 *   hidden・expected：伏せ駒の遊び方。hidden は裏の駒のマスの一覧、expected は側ごとの裏の駒の期待値
 * 戻り値 { scored: [{ from, to, score }], depth, nodes }（scored は、点の高い順）
 */
export function analyze(board, side, { depth = 2, nodes = 0, maxDepth = 8, hidden = null, expected = null } = {}) {
    const work = [...board];
    const ctx = { nodes: 0, limit: 0, aborted: false, history: new Int32Array(CELLS * CELLS), hidden: null, frozen: null, expected };
    if (hidden) {
        ctx.hidden = new Uint8Array(CELLS);
        for (const sq of hidden) ctx.hidden[sq] = 1;
        ctx.frozen = new Uint8Array(CELLS);
    }
    let moves = rootMoves(work, side, ctx, 0);
    if (!moves.length) return { scored: [], depth: 0, nodes: 0 };
    const play = (m, d, alpha, beta) => {
        const undo = make(work, fromOf(m), toOf(m), ctx);
        const score = -search(work, 1 - side, d - 1, -beta, -alpha, 1, ctx);
        undo();
        return score;
    };
    if (!nodes) {
        const scored = moves.map(m => ({ from: fromOf(m), to: toOf(m), score: play(m, depth, -INF, INF) }));
        scored.sort((a, b) => b.score - a.score);
        return { scored, depth, nodes: ctx.nodes };
    }
    // 反復深化：浅い読みの最善手を先に読んで、枝を刈りやすくする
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
            scored.push({ from: fromOf(m), to: toOf(m), score, move: m });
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
        if (alpha > WIN) break;                 // 詰みが見えた
        if (ctx.nodes > nodes * 0.3) break;     // 次の深さは数倍かかるので、見込みで止める
    }
    // 1手目も読めなかったときの代わり（深さ1）
    if (!result) {
        ctx.limit = 0;
        ctx.aborted = false;
        result = moves.map(m => ({ from: fromOf(m), to: toOf(m), score: play(m, 1, -INF, INF) })).sort((a, b) => b.score - a.score);
        done = 1;
    }
    return { scored: result.map(({ from, to, score }) => ({ from, to, score })), depth: done, nodes: ctx.nodes };
}
