/**
 * ダックチェスの CPU（DOM に依存しない）
 * アヒルが塞ぐのは、相手の次の1手だけ（相手は指したあとに、必ず別の升へ動かす）。
 * そこで、指し手を読み、アヒルは「相手の取る手・進む道を塞ぐ升」の上位いくつかだけを調べる
 * 王手はないので、王を取られる形かどうかは、次の相手の番で王を取る手があるかで分かる
 *
 * 読む量は局面の数（nodeLimit）で打ち切る。時間は使わない
 */

import { Position, moveFrom, moveTo, movePromo, moveFlag, moveToUci, sqName, sqOf, FLAG_EP, FLAG_CASTLE, PAWN, KNIGHT, KING } from './rules.js';
import { evaluate, MATE } from './engine.js';

const INF = 32000;
const VALUE = [0, 100, 320, 330, 500, 900, 10000];
const Q_DEPTH = 4;
const DUCK_LEVELS = {
    normal: { maxDepth: 2, rootDucks: 3, nodeLimit: 15000, noise: 35, slip: 0.35 },
    strong: { maxDepth: 4, rootDucks: 4, nodeLimit: 60000 }
};

export function positionOfView(view) {
    const pos = new Position(view.fen, { goal: view.goal === 'standard' ? null : view.goal, ducks: true });
    pos.duck = view.duck ? sqOf(view.duck) : -1;
    return pos;
}

const victimOf = (pos, m) => (moveFlag(m) === FLAG_CASTLE ? 0 : moveFlag(m) === FLAG_EP ? PAWN : pos.board[moveTo(m)] & 7);
const capturesKing = (pos, moves) => moves.find(m => victimOf(pos, m) === KING);
// 取る手（価値の高い駒を、価値の低い駒で）・成る手の順。同じ点は並びのまま
const order = (pos, moves) => {
    const sorted = new Array(moves.length);
    const keys = new Float64Array(moves.length);
    for (let i = 0; i < moves.length; i++) {
        const m = moves[i];
        const victim = victimOf(pos, m);
        const key = victim ? VALUE[victim] * 10 - VALUE[pos.board[moveFrom(m)] & 7] / 100 : movePromo(m) ? 900 : 0;
        let j = i;
        while (j > 0 && keys[j - 1] < key) {
            sorted[j] = sorted[j - 1];
            keys[j] = keys[j - 1];
            j--;
        }
        sorted[j] = m;
        keys[j] = key;
    }
    return sorted;
};

// アヒルの候補の重み（呼ぶたびに作り直さず、使い回す）
const weight = new Float64Array(128);
const touched = new Uint8Array(128);
let touchedCount = 0;
const replies = [];
function addWeight(pos, previous, sq, value) {
    if (!pos.inside[sq] || pos.board[sq] || sq === previous) return;
    if (weight[sq] === 0) touched[touchedCount++] = sq;
    weight[sq] += value;
}

// アヒルの置き場所の候補（良さそうな順に count 個まで）。pos は指したあと（手番は相手）。previous は今の升（置けない）
export function duckChoices(pos, previous, count) {
    pos.duck = -1;
    replies.length = 0;
    pos.generate(replies);
    pos.duck = previous;
    touchedCount = 0;
    for (let n = 0; n < replies.length; n++) {
        const m = replies[n];
        const from = moveFrom(m);
        const to = moveTo(m);
        const piece = pos.board[from] & 7;
        const victim = victimOf(pos, m);
        const value = victim === KING ? 100000 : victim ? VALUE[victim] : movePromo(m) ? 800 : 1;
        if (!victim) addWeight(pos, previous, to, value);
        if (piece === KNIGHT || moveFlag(m) === FLAG_CASTLE) continue;
        const dr = (to >> 4) - (from >> 4);
        const df = (to & 7) - (from & 7);
        const step = Math.sign(dr) * 16 + Math.sign(df);
        for (let sq = from + step, i = 1; i < Math.max(Math.abs(dr), Math.abs(df)); sq += step, i++) addWeight(pos, previous, sq, value);
    }
    let out;
    if (count === 1) {
        // 読みの中では1つだけ要るので、並べ替えずに一番重いマス（同じならマスの番号が小さい方）を探す
        let best = -1;
        for (let i = 0; i < touchedCount; i++) {
            const sq = touched[i];
            if (best < 0 || weight[sq] > weight[best] || (weight[sq] === weight[best] && sq < best)) best = sq;
        }
        out = best < 0 ? [] : [best];
    } else {
        out = Array.from(touched.subarray(0, touchedCount)).sort((a, b) => weight[b] - weight[a] || a - b).slice(0, count);
    }
    for (let i = 0; i < touchedCount; i++) weight[touched[i]] = 0;
    for (let sq = 0; out.length < 1 && sq < 128; sq++) if (pos.inside[sq] && !pos.board[sq] && sq !== previous) out.push(sq);
    return out;
}

class Abort extends Error {}

function createSearch(pos, nodeLimit) {
    let nodes = 0;
    const tick = () => { if (++nodes > nodeLimit) throw new Abort(); };

    const quiesce = (alpha, beta, ply, depth) => {
        tick();
        const moves = pos.generate([], true);
        if (capturesKing(pos, moves) !== undefined) return MATE - ply;
        const stand = evaluate(pos);
        if (stand >= beta || depth >= Q_DEPTH) return stand;
        let best = Math.max(alpha, stand);
        for (const m of order(pos, moves)) {
            pos.makeUnchecked(m);
            const score = -quiesce(-beta, -best, ply + 1, depth + 1);
            pos.unmake();
            if (score > best) best = score;
            if (best >= beta) break;
        }
        return best;
    };

    // 手番の側から見た点
    const negamax = (depth, alpha, beta, ply) => {
        // 相手が中央に着いた（王を中央へ）
        if (pos.goal && pos.goalWinner() !== null) return -MATE + ply;
        if (depth <= 0) return quiesce(alpha, beta, ply, 0);
        tick();
        const moves = pos.generate([]);
        if (capturesKing(pos, moves) !== undefined) return MATE - ply;
        if (!moves.length) return MATE - ply;   // 指せる手がない人の勝ち
        let best = -INF;
        for (const m of order(pos, moves)) {
            const previous = pos.duck;
            pos.makeUnchecked(m);
            for (const duck of duckChoices(pos, previous, 1)) {
                pos.duck = duck;
                const score = -negamax(depth - 1, -beta, -Math.max(alpha, best), ply + 1);
                if (score > best) best = score;
                pos.duck = previous;
            }
            pos.unmake();
            if (best >= beta) break;
        }
        return best;
    };

    // 指し手 m とアヒル duck の組の点
    const pair = (m, duck, depth) => {
        const previous = pos.duck;
        const sp = pos.sp;
        pos.makeUnchecked(m);
        pos.duck = duck;
        try {
            return -negamax(depth - 1, -INF, INF, 1);
        } finally {
            // 打ち切りで途中の手が残っていても、元の局面まで戻す
            while (pos.sp > sp) pos.unmake();
            pos.duck = previous;
        }
    };

    return { pair };
}

/**
 * 根の手ごとの点（点の高い順）。{ move, duck, score }（王を取る手の duck は -1）
 * extra：必ず同じ深さで点を出す組 { move, duck }（分かれ目で、指された手を比べる）
 */
export function analyzeDuck(pos, { maxDepth, rootDucks, nodeLimit }, extra = null) {
    const moves = order(pos, pos.generate([]));
    const king = capturesKing(pos, moves);
    if (king !== undefined) return { scored: [{ move: king, duck: -1, score: MATE }], played: extra && { ...extra, score: extra.move === king ? MATE : 0 } };
    const previous = pos.duck;
    const candidates = moves.map((move) => {
        pos.makeUnchecked(move);
        const ducks = duckChoices(pos, previous, rootDucks);
        pos.unmake();
        return { move, ducks };
    });
    // 深さ1は必ず読み切る。そのあとは、局面の数で打ち切る
    let scored = null;
    let played = null;
    for (let depth = 1; depth <= maxDepth; depth++) {
        const search = createSearch(pos, depth === 1 ? Infinity : nodeLimit);
        try {
            const next = candidates.map(({ move, ducks }) => {
                let best = null;
                for (const duck of ducks) {
                    const score = search.pair(move, duck, depth);
                    if (!best || score > best.score) best = { move, duck, score };
                }
                return best;
            }).filter(Boolean);
            const mine = extra && { ...extra, score: search.pair(extra.move, extra.duck, depth) };
            next.sort((a, b) => b.score - a.score);
            scored = next;
            played = mine;
            candidates.sort((a, b) => next.findIndex(x => x.move === a.move) - next.findIndex(x => x.move === b.move));
        } catch (error) {
            if (!(error instanceof Abort)) throw error;
            break;
        }
    }
    return { scored: scored ?? [], played };
}

const toView = (move, duck) => {
    const uci = moveToUci(move);
    return { from: uci.slice(0, 2), to: uci.slice(2, 4), promo: uci[4] ?? null, duck: duck >= 0 ? sqName(duck) : null };
};

export function chooseDuckMove(view, level, random, { slip = true } = {}) {
    if (!view.moves.length) return null;
    const pos = positionOfView(view);
    if (level === 'easy') {
        // ほとんど無作為。ときどき、王が取れれば取る
        const legal = pos.generate([]);
        const king = capturesKing(pos, legal);
        if (king !== undefined && random() < 0.5) return toView(king, -1);
        const move = legal[Math.floor(random() * legal.length)];
        if (victimOf(pos, move) === KING) return toView(move, -1);
        const previous = pos.duck;
        pos.makeUnchecked(move);
        const free = [];
        for (let sq = 0; sq < 128; sq++) if (pos.inside[sq] && !pos.board[sq] && sq !== previous) free.push(sq);
        pos.unmake();
        return toView(move, free[Math.floor(random() * free.length)]);
    }
    const opt = DUCK_LEVELS[level] ?? DUCK_LEVELS.normal;
    const { scored } = analyzeDuck(pos, opt);
    let best = scored[0];
    if (!best) return null;
    if (best.score < MATE - 200) {
        const safe = scored.filter(s => s.score > -MATE + 200);
        if (slip && opt.slip && safe.length && random() < opt.slip) best = safe[Math.floor(random() * safe.length)];
        else if (opt.noise) {
            let value = -Infinity;
            for (const s of scored) {
                const noisy = s.score + (s.score < -MATE + 200 ? 0 : random() * opt.noise);
                if (noisy > value) {
                    value = noisy;
                    best = s;
                }
            }
        }
    }
    return toView(best.move, best.duck);
}

// 引き分けの提案を受けるか。手番は提案した側なので、点を裏返して CPU から見る
export function duckWantsDraw(view, level) {
    const score = -(analyzeDuck(positionOfView(view), DUCK_LEVELS.normal).scored[0]?.score ?? 0);
    if (level === 'easy') return score < 50;
    return score <= -150 || (view.ply >= 60 && Math.abs(score) <= 30);
}
