/**
 * 詰将棋を解く処理（DOM に依存しない。画面と、問題を作る scripts/tsume-make.mjs が同じものを使う）
 *
 * 攻め方は先手（玉はいなくてよい）、玉方は後手。攻め方は王手を続ける。ここでの n は攻め方の残りの手の数（3手詰なら 2）
 * 二歩・行き所のない駒・打ち歩詰めは、盤の処理（rules.js）が合法手にしない
 * 無駄合い：玉方が持ち駒を打って王手を遮っても、その駒を取ってそのまま詰む合駒は、応手に数えない
 */

import { OU, FU, SENTE, SIZE, rowOf, colOf, moveFrom, moveTo, isDrop, typeOf, pieceOf, deadEnd, makeDrop, STEPS, RAYS } from './rules.js';

// 前に玉の逃げ道になった手を、次も最初に試す（残りの手数ごと）。答えは変わらず、読む量だけが減る
const killers = [];

// 王手を遮れる升（玉から8方向の、次の駒までの空いた升）
function blockSquares(pos) {
    const king = pos.kings[pos.side];
    const squares = new Set();
    for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
            if (!dr && !dc) continue;
            for (let r = rowOf(king) + dr, c = colOf(king) + dc; r >= 0 && r < SIZE && c >= 0 && c < SIZE; r += dr, c += dc) {
                if (pos.board[r * SIZE + c]) break;
                squares.add(r * SIZE + c);
            }
        }
    }
    return squares;
}

// 王手されている側の、指し手の候補（盤の駒の手と、王手を遮れる升への打ち。二歩と行き所のない駒は作らない）
// 打ちを全部の升に作ってから捨てると遅いので、盤の手だけを作ってから、遮れる升への打ちを足す
const NO_HAND = [0, 0, 0, 0, 0, 0, 0, 0];
function evasionCandidates(pos) {
    const side = pos.side;
    const hand = pos.hands[side];
    pos.hands[side] = NO_HAND;
    const moves = pos.pseudoMoves();
    pos.hands[side] = hand;
    for (const to of blockSquares(pos)) {
        for (let type = 1; type < OU; type++) {
            if (!hand[type] || deadEnd(side, type, to)) continue;
            if (type === FU && hasPawn(pos, side, colOf(to))) continue;
            moves.push(makeDrop(type, to));
        }
    }
    return moves;
}

function hasPawn(pos, side, col) {
    for (let sq = col; sq < SIZE * SIZE; sq += SIZE) if (pos.board[sq] === pieceOf(side, FU)) return true;
    return false;
}

// 攻め方の手の候補（盤の駒の手と、玉に利く升への打ち）。王手にならない盤の手は、呼ぶ側で除く
function attackCandidates(pos) {
    const side = pos.side;
    const hand = pos.hands[side];
    pos.hands[side] = NO_HAND;
    const moves = pos.pseudoMoves();
    pos.hands[side] = hand;
    const king = pos.kings[side ^ 1];
    for (let type = 1; type < OU; type++) {
        if (!hand[type]) continue;
        const add = (to) => {
            if (deadEnd(side, type, to) || (type === FU && hasPawn(pos, side, colOf(to)))) return;
            moves.push(makeDrop(type, to));
        };
        // 玉の側の向きで利きを引くと、その駒が王手になる升が分かる
        for (const to of STEPS[side ^ 1][type][king]) if (!pos.board[to]) add(to);
        for (const ray of RAYS[side ^ 1][type][king]) {
            for (const to of ray) {
                if (pos.board[to]) break;
                add(to);
            }
        }
    }
    return moves;
}

// 打って遮った駒（手 m）が、無駄合いか。m は指す前の局面の合法な打ち
function futile(pos, m) {
    const to = moveTo(m);
    pos.make(m);
    let result = false;
    // 取れない駒は、無駄合いではない
    if (!pos.attacked(to, pos.side)) {
        pos.unmake(m);
        return false;
    }
    for (const c of pos.pseudoMoves()) {
        if (isDrop(c) || moveTo(c) !== to) continue;
        pos.make(c);
        result = pos.inCheck() && pos.legalAfter(c) && mated(pos, 0);
        pos.unmake(c);
        if (result) break;
    }
    pos.unmake(m);
    return result;
}

// 玉方の応手（無駄合いを除いた合法手）
export function defences(pos) {
    return evasionCandidates(pos).filter(m => pos.isLegal(m) && !(isDrop(m) && futile(pos, m)));
}

// 王手された玉方が、攻め方があと n 手指すうちに必ず詰まされるか
export function mated(pos, n) {
    const moves = evasionCandidates(pos);
    const killer = killers[n];
    // 打ちは無駄合いかどうかの判定が重いので、盤の駒の手を先に調べる
    moves.sort((a, b) => (a === killer ? -1 : b === killer ? 1 : isDrop(a) - isDrop(b)));
    for (const m of moves) {
        if (!pos.isLegal(m) || (isDrop(m) && futile(pos, m))) continue;
        if (n === 0) return false;
        pos.make(m);
        const escaped = !canMate(pos, n);
        pos.unmake(m);
        if (escaped) {
            killers[n] = m;
            return false;
        }
    }
    return true;
}

// 手 m（王手でなければ false）を指すと、残り n 手（m を含む）以内に詰むか
export function wins(pos, m, n) {
    pos.make(m);
    const ok = pos.inCheck() && pos.legalAfter(m) && mated(pos, n - 1);
    pos.unmake(m);
    return ok;
}

export function canMate(pos, n) {
    for (const m of attackCandidates(pos)) if (wins(pos, m, n)) return true;
    return false;
}

// 玉方の逃れる手：このあと攻め方が n 回指しても詰まない応手。動かした駒（升 to）を取る手、玉の手、盤の手、打ちの順に選ぶ。なければ null
export function escapeMove(pos, n, to) {
    const rank = m => (!isDrop(m) && moveTo(m) === to ? 0 : !isDrop(m) && moveFrom(m) === pos.kings[pos.side] ? 1 : isDrop(m) ? 3 : 2);
    const moves = defences(pos).sort((a, b) => rank(a) - rank(b) || a - b);
    return moves.find(m => {
        pos.make(m);
        const escaped = n === 0 || !canMate(pos, n);
        pos.unmake(m);
        return escaped;
    }) ?? null;
}

export const winningMoves = (pos, n) => attackCandidates(pos).filter(m => wins(pos, m, n));

export function mateDistance(pos, max) {
    for (let n = 1; n <= max; n++) if (canMate(pos, n)) return n;
    return max + 1;
}

// 攻め方の指し手（いちばん短く詰む手）。詰まないときは null
export function attackerMove(pos, left) {
    const n = mateDistance(pos, left);
    return n > left ? null : winningMoves(pos, n).sort((a, b) => a - b)[0];
}

// 玉方の応手：詰むまでがいちばん長くなる手。同じ長さなら、盤の駒の手を先にする
export function defenderMove(pos, left) {
    let best = null;
    let bestDistance = 0;
    for (const m of defences(pos).sort((a, b) => isDrop(a) - isDrop(b) || a - b)) {
        pos.make(m);
        const d = mateDistance(pos, left);
        pos.unmake(m);
        if (d > bestDistance) {
            best = m;
            bestDistance = d;
        }
    }
    return best;
}

// 王手された玉方に、応手がない（詰んだ）か
export const isMate = (pos) => pos.inCheck() && mated(pos, 0);

// 玉方の持ち駒：盤と攻め方の持ち駒にない駒の全部（玉は除く）
export function fillDefenderHand(pos) {
    const total = [0, 18, 4, 4, 4, 4, 2, 2];
    for (const p of pos.board) {
        if (p && typeOf(p) !== OU) total[typeOf(p) > OU ? typeOf(p) - OU : typeOf(p)]--;
    }
    for (let t = 1; t < OU; t++) {
        total[t] -= pos.hands[SENTE][t];
        if (total[t] < 0) return false;
        pos.hands[SENTE ^ 1][t] = total[t];
    }
    pos.refresh();
    return true;
}
