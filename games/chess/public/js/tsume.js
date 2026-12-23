/**
 * 詰めチェスを解く処理（DOM に依存しない。画面と、問題を作る scripts/tsume-make.mjs が同じものを使う）
 * 攻め方は白。「n 手詰め」は、白が n 回指すうちに、黒がどう応じてもチェックメイトにできること
 */

import { moveToUci } from './rules.js';

// 前に黒の逃げ道になった手を、次も最初に試す（残りの手数ごと）。答えは変わらず、読む量だけが減る
const killers = [];

// 手番（黒）が、白のあと n 回の手で必ず詰まされるか。指せる手がなくチェックされていれば、もう詰んでいる
export function mated(pos, n) {
    const moves = pos.generate([]);
    const killer = killers[n];
    const at = killer === undefined ? -1 : moves.indexOf(killer);
    if (at > 0) [moves[0], moves[at]] = [moves[at], moves[0]];
    let any = false;
    for (const m of moves) {
        if (!pos.make(m)) continue;
        any = true;
        const escaped = n === 0 || !canMate(pos, n);
        pos.unmake();
        if (escaped) {
            killers[n] = m;
            return false;
        }
    }
    return any || pos.inCheck();
}

// 手番（白）が指して、n 手以内に詰むか
export function canMate(pos, n) {
    for (const m of pos.generate([])) if (wins(pos, m, n)) return true;
    return false;
}

// 手 m を指すと、残り n 手（m を含む）以内に詰むか
export function wins(pos, m, n) {
    if (!pos.make(m)) return false;
    // 最後の1手は、チェックでなければ詰まない
    const ok = (n > 1 || pos.inCheck()) && mated(pos, n - 1);
    pos.unmake();
    return ok;
}

// 黒の逃れる手：このあと白が n 回指しても詰まない手。動かした駒（to の升）を取る手を先にする。なければ null
export function escapeMove(pos, n, to) {
    const rank = m => (moveToUci(m).slice(2, 4) === to ? 0 : 1);
    const moves = pos.legalMoves().sort((a, b) => rank(a) - rank(b) || moveToUci(a).localeCompare(moveToUci(b)));
    return moves.find(m => {
        pos.make(m);
        const escaped = n === 0 || !canMate(pos, n);
        pos.unmake();
        return escaped;
    }) ?? null;
}

export const winningMoves = (pos, n) => pos.legalMoves().filter(m => wins(pos, m, n));

// 何手で詰むか（max 手までで詰まなければ max + 1）
export function mateDistance(pos, max) {
    for (let n = 1; n <= max; n++) if (canMate(pos, n)) return n;
    return max + 1;
}

// 白の指し手（いちばん短く詰む手）。詰まないときは null
export function attackerMove(pos, left) {
    const n = mateDistance(pos, left);
    if (n > left) return null;
    return winningMoves(pos, n).sort((a, b) => moveToUci(a).localeCompare(moveToUci(b)))[0];
}

// 黒の応手：詰むまでがいちばん長くなる手（同じ長さなら、表記の順で最初の手）。left は白の残りの手数
export function defenderMove(pos, left) {
    let best = null;
    let bestDistance = 0;
    for (const m of pos.legalMoves().sort((a, b) => moveToUci(a).localeCompare(moveToUci(b)))) {
        pos.make(m);
        const d = mateDistance(pos, left);
        pos.unmake();
        if (d > bestDistance) {
            best = m;
            bestDistance = d;
        }
    }
    return best;
}
