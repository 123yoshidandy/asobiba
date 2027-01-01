/**
 * CPU の評価と読み（DOM に依存しない。時間は使わず、深さと探索する局面の数で打ち切るので、端末の速さによらず同じ手になる）
 *
 * 評価（score は手番の側から見た点。大きいほど良い）
 *   駒の価値（兵10・仕/相20・馬40・炮45・車90。兵は河を渡ると増える）と、位置（中央の筋・前進・相手の将に近い攻め駒）
 * 読み
 *   アルファベータ法（ネガマックス）。取る手を価値の高い順に、静かな手は履歴の高い順に読む。王手は1手深く読む。
 *   葉では取る手だけをさらに読む（静止探索）。動ける手がなければ詰み（負け）
 */

import { RED, KING, ADVISOR, ELEPHANT, HORSE, ROOK, CANNON, PAWN, CELLS, COLS, pseudoMovesFrom, captureTargets, inCheck, attacked, kingSquare } from './rules.js';

export const MATE = 100000;
export const WIN = MATE - 1000;     // これより大きい（小さい）点は、詰みが見えている
const INF = MATE * 2;
const VALUE = [0, 0, 20, 20, 40, 90, 45, 10];  // 駒の種類ごとの価値（将は取られないので 0）
const ORDER_VALUE = [0, 100, 20, 20, 40, 90, 45, 10]; // 取る手の並べ替え用（将も大きく）
const MAX_PLY = 40;

const rowOf = (sq) => Math.floor(sq / COLS);
const colOf = (sq) => sq % COLS;

// 評価は読みの大半の時間を占めるので、駒とマスで決まる分は、先に表にしておく（値はすべて整数）
const BASE = new Int16Array(16 * CELLS);          // 駒の番号×マス：駒の価値と位置の点
const NEAR_WEIGHT = [0, 0, 0, 0, 2, 1, 2, 2];     // 相手の将への近さの重み（種類ごと）
const NEAR = new Int8Array(CELLS * CELLS);        // 将のマス×マス：近さ
for (let sq = 0; sq < CELLS; sq++) {
    for (let k = 0; k < CELLS; k++) NEAR[k * CELLS + sq] = Math.max(0, 8 - Math.abs(rowOf(sq) - rowOf(k)) - Math.abs(colOf(sq) - colOf(k)));
}
for (let p = 1; p < 16; p++) {
    const type = p & 7;
    if (!type) continue;
    for (let sq = 0; sq < CELLS; sq++) {
        const advance = (p >> 3) === RED ? 9 - rowOf(sq) : rowOf(sq);   // 自分の側の端から何行進んだか（0〜9）
        const center = 4 - Math.abs(colOf(sq) - 4);                     // 中央の筋ほど大きい（0〜4）
        let v = VALUE[type];
        switch (type) {
            case PAWN:
                if (advance < 5) v += (advance - 3) * 3;
                else if (advance === 9) v += 2;
                else v += 14 + (advance - 5) * 4 + center * 2;
                break;
            case HORSE:
                v += center * 3 + (advance >= 3 && advance <= 7 ? 3 : 0);
                break;
            case ROOK:
                v += advance >= 5 ? 5 : 0;
                break;
            case CANNON:
                v += center * 2;
                break;
            case ADVISOR:
            case ELEPHANT:
                v += center === 4 ? 2 : 0;
                break;
            default:
        }
        BASE[p * CELLS + sq] = v;
    }
}
const PALACES = [3, 4, 5, 12, 13, 14, 21, 22, 23, 66, 67, 68, 75, 76, 77, 84, 85, 86];
const kings = [-1, -1];   // 作業用

// 評価：手番 side から見た点。ctx は伏せ駒の読み（裏の駒と、読みの中で裏から動いた駒は、期待値だけで数える）
export function evaluate(board, side, ctx = null) {
    kings[0] = kings[1] = -1;
    for (let i = 0; i < PALACES.length; i++) {
        const sq = PALACES[i];
        if ((board[sq] & 7) === KING) kings[board[sq] >> 3] = sq;
    }
    const hidden = ctx?.hidden;
    let total = 6;   // 手番の分
    for (let sq = 0; sq < CELLS; sq++) {
        const p = board[sq];
        if (!p) continue;
        const owner = p >> 3;
        const type = p & 7;
        let v = BASE[p * CELLS + sq];
        const ek = kings[1 - owner];
        const near = ek < 0 ? 0 : NEAR[ek * CELLS + sq];
        if (hidden) {
            if (hidden[sq] || ctx.frozen[sq]) {
                total += owner === side ? ctx.expected[owner] : -ctx.expected[owner];
                continue;
            }
            if (type === ADVISOR || type === ELEPHANT) v += 6 + near * 2;   // 表の仕・相は、どこへでも行ける
        }
        v += near * NEAR_WEIGHT[type];
        total += owner === side ? v : -v;
    }
    return total;
}

// ---- 読みの中で差分で持つもの ----
// occ：側ごとの駒のあるマスのビット（1側3語）。駒のないマスを見ずに、マスの小さい順に駒を回る
// score：伏せ駒がないときの、赤から見た評価（手番の分を除く）。kings は将のマス

// from の駒が to へ動く（taken は取られる駒）。ビットの反転なので、同じ呼び出しで元に戻る
function flip(occ, moving, taken, from, to) {
    const own = (moving >> 3) * 3;
    occ[own + (from >> 5)] ^= 1 << (from & 31);
    occ[own + (to >> 5)] ^= 1 << (to & 31);
    if (taken) occ[(taken >> 3) * 3 + (to >> 5)] ^= 1 << (to & 31);
}

// 赤から見た、駒1つの点
function term(kingCells, p, sq) {
    const owner = p >> 3;
    const ek = kingCells[1 - owner];
    const v = BASE[p * CELLS + sq] + (ek < 0 ? 0 : NEAR[ek * CELLS + sq] * NEAR_WEIGHT[p & 7]);
    return owner === RED ? v : -v;
}

// 盤の全部を数え直す
function recount(board, ctx) {
    const { occ, kings: kingCells } = ctx;
    kingCells[0] = kingSquare(board, 0);
    kingCells[1] = kingSquare(board, 1);
    occ.fill(0);
    let score = 0;
    for (let sq = 0; sq < CELLS; sq++) {
        const p = board[sq];
        if (!p) continue;
        occ[(p >> 3) * 3 + (sq >> 5)] |= 1 << (sq & 31);
        score += term(kingCells, p, sq);
    }
    ctx.score = score;
}

// 伏せ駒がないときの、指した後の評価の更新（board は指した後の盤）。戻すときは、前の score と kings を入れ直す
function advance(board, ctx, moving, taken, from, to) {
    if ((moving & 7) === KING || (taken & 7) === KING) {
        // 将が動くと、相手の駒の近さの点がすべて変わるので、数え直す
        const kingCells = ctx.kings;
        kingCells[0] = kingSquare(board, 0);
        kingCells[1] = kingSquare(board, 1);
        let score = 0;
        for (let w = 0; w < 6; w++) {
            for (let m = ctx.occ[w]; m; m &= m - 1) {
                const sq = (w % 3) * 32 + 31 - Math.clz32(m & -m);
                score += term(kingCells, board[sq], sq);
            }
        }
        ctx.score = score;
        return;
    }
    const kingCells = ctx.kings;
    ctx.score += term(kingCells, moving, to) - term(kingCells, moving, from) - (taken ? term(kingCells, taken, to) : 0);
}

// 手は from * 128 + to の整数で持つ
const encode = (from, to) => from * 128 + to;
const fromOf = (m) => m >> 7;
const toOf = (m) => m & 127;

// 将のマス×マス：1 は将と同じ行か列、2 は将の斜め隣（馬の足・象の目になる所）
const LINE = new Uint8Array(CELLS * CELLS);
for (let k = 0; k < CELLS; k++) {
    for (let sq = 0; sq < CELLS; sq++) {
        const dr = Math.abs(rowOf(sq) - rowOf(k));
        const dc = Math.abs(colOf(sq) - colOf(k));
        LINE[k * CELLS + sq] = !dr || !dc ? 1 : dr === 1 && dc === 1 ? 2 : 0;
    }
}
// 王手でないとき、この手で自分の将が危なくなることはないと、盤を見ずに言えるか
// （将の行・列に出入りせず、将の斜め隣から駒がどかなければ、相手の利きは増えない）
const harmless = (ks, from, to) => !LINE[ks * CELLS + from] && LINE[ks * CELLS + to] !== 1;

const targets = [];   // 作業用（駒1つの動き先）
const captures = new Int16Array(32);   // 作業用（駒1つの取り先）
const MAX_MOVES = 256;
const buffers = [];   // 読む深さごとの手の置き場（作り直さずに使い回す）

// 手を moves に点の高い順で書き、数を返す（ply は置き場の番号）
function generate(board, side, capturesOnly, ctx, ttMove, ply) {
    const buffer = buffers[ply] ??= { moves: new Int32Array(MAX_MOVES), scores: new Int32Array(MAX_MOVES), count: 0 };
    const { moves, scores } = buffer;
    let count = 0;
    const hidden = ctx?.hidden ?? null;
    const frozen = ctx?.frozen;
    for (let w = 0; w < 3; w++) for (let bits = ctx.occ[side * 3 + w]; bits; bits &= bits - 1) {
        const from = w * 32 + 31 - Math.clz32(bits & -bits);
        const p = board[from];
        if (frozen?.[from]) continue;   // 裏から動いた駒は、中身が分からないので先は読まない
        let found;
        let size;
        if (capturesOnly) {
            size = captureTargets(board, from, captures, hidden);
            found = captures;
        } else {
            targets.length = 0;
            found = pseudoMovesFrom(board, from, targets, hidden);
            size = found.length;
        }
        for (let k = 0; k < size; k++) {
            const to = found[k];
            const victim = board[to];
            const move = encode(from, to);
            // 並べ替えの点：前の反復の最善手 > 取る手（価値の高い駒を、安い駒で） > 履歴の高い静かな手
            let s;
            if (move === ttMove) s = 1e9;
            else if (victim) s = 1e6 + ORDER_VALUE[victim & 7] * 16 - (p & 7);
            else s = ctx.history[from * CELLS + to];
            // 点の高い順に差し込む（同じ点は、作った順。手の数は高々 100 ほど）
            let j = count++ - 1;
            while (j >= 0 && scores[j] < s) {
                moves[j + 1] = moves[j];
                scores[j + 1] = scores[j];
                j--;
            }
            moves[j + 1] = move;
            scores[j + 1] = s;
        }
    }
    buffer.count = count;
    return buffer;
}

// 盤を1手進め、戻すための関数を返す（伏せ駒の印も動かす）
function make(board, from, to, ctx) {
    const moving = board[from];
    const taken = board[to];
    board[to] = moving;
    board[from] = 0;
    const { hidden, frozen, occ } = ctx;
    flip(occ, moving, taken, from, to);
    if (!hidden) {
        const { score } = ctx;
        const red = ctx.kings[0];
        const black = ctx.kings[1];
        advance(board, ctx, moving, taken, from, to);
        return () => {
            board[from] = moving;
            board[to] = taken;
            flip(occ, moving, taken, from, to);
            ctx.score = score;
            ctx.kings[0] = red;
            ctx.kings[1] = black;
        };
    }
    const before = [hidden[from], hidden[to], frozen[from], frozen[to]];
    frozen[to] = hidden[from] || frozen[from];
    frozen[from] = hidden[from] = hidden[to] = 0;
    return () => {
        board[from] = moving;
        board[to] = taken;
        flip(occ, moving, taken, from, to);
        [hidden[from], hidden[to], frozen[from], frozen[to]] = before;
    };
}

function quiesce(board, side, alpha, beta, ply, ctx) {
    ctx.nodes++;
    const stand = ctx.hidden ? evaluate(board, side, ctx) : side === RED ? 6 + ctx.score : 6 - ctx.score;
    if (stand >= beta) return stand;
    if (ply >= MAX_PLY) return stand;
    if (stand > alpha) alpha = stand;
    const { moves, count } = generate(board, side, true, ctx, 0, ply);
    const ks = count ? kingSquare(board, side) : -1;
    const safeNow = count > 1 && ks >= 0 && !inCheck(board, side, Boolean(ctx.hidden));
    for (let i = 0; i < count; i++) {
        const m = moves[i];
        const from = fromOf(m);
        const to = toOf(m);
        let score = null;
        if (ctx.hidden) {
            const undo = make(board, from, to, ctx);
            if ((safeNow && harmless(ks, from, to)) || !inCheck(board, side, true)) score = -quiesce(board, 1 - side, -beta, -alpha, ply + 1, ctx);
            undo();
        } else {
            // 伏せ駒がなければ、ここで直接動かして戻す
            const moving = board[from];
            const taken = board[to];
            board[to] = moving;
            board[from] = 0;
            if ((safeNow && harmless(ks, from, to)) || !attacked(board, side, (moving & 7) === KING ? to : ctx.kings[side])) {
                const before = ctx.score;
                const red = ctx.kings[0];
                const black = ctx.kings[1];
                flip(ctx.occ, moving, taken, from, to);
                advance(board, ctx, moving, taken, from, to);
                score = -quiesce(board, 1 - side, -beta, -alpha, ply + 1, ctx);
                flip(ctx.occ, moving, taken, from, to);
                ctx.score = before;
                ctx.kings[0] = red;
                ctx.kings[1] = black;
            }
            board[from] = moving;
            board[to] = taken;
        }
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
    const { moves, count } = generate(board, side, false, ctx, 0, ply);
    const ks = kingSquare(board, side);
    const safeNow = !checked && ks >= 0;
    for (let i = 0; i < count; i++) {
        const m = moves[i];
        const from = fromOf(m);
        const to = toOf(m);
        const moving = board[from];
        const taken = board[to];
        const undo = ctx.hidden ? make(board, from, to, ctx) : null;
        if (!undo) {
            board[to] = moving;
            board[from] = 0;
        }
        let score = null;
        if ((safeNow && harmless(ks, from, to)) || !(ctx.hidden ? inCheck(board, side, true) : attacked(board, side, (moving & 7) === KING ? to : ctx.kings[side]))) {
            legal++;
            if (undo) score = -search(board, 1 - side, depth - 1, -beta, -alpha, ply + 1, ctx);
            else {
                const before = ctx.score;
                const red = ctx.kings[0];
                const black = ctx.kings[1];
                flip(ctx.occ, moving, taken, from, to);
                advance(board, ctx, moving, taken, from, to);
                score = -search(board, 1 - side, depth - 1, -beta, -alpha, ply + 1, ctx);
                flip(ctx.occ, moving, taken, from, to);
                ctx.score = before;
                ctx.kings[0] = red;
                ctx.kings[1] = black;
            }
        }
        if (undo) undo();
        else {
            board[from] = moving;
            board[to] = taken;
        }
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
    const { moves, count } = generate(board, side, false, ctx, first, 0);
    for (const m of moves.slice(0, count)) {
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
    const ctx = { nodes: 0, limit: 0, aborted: false, occ: new Int32Array(6), kings: new Int8Array(2), score: 0, history: new Int32Array(CELLS * CELLS), hidden: null, frozen: null, expected };
    if (hidden) {
        ctx.hidden = new Uint8Array(CELLS);
        for (const sq of hidden) ctx.hidden[sq] = 1;
        ctx.frozen = new Uint8Array(CELLS);
    }
    recount(work, ctx);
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
