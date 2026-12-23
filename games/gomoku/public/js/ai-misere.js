/**
 * 逆ルール（5つ並べたら負け）の読み（DOM に依存しない。乱数は盤から作ったシードだけ）
 *
 * 考え方
 * - 自分が置くと五連になる点（毒の点）には置けない。置ける点がなくなった側が、五連を作って負ける
 * - 相手にとって毒の点は、自分だけが置ける予備の手。自分の毒の点は、相手だけが置ける。予備の手が多いほうが最後まで置ける
 *   だから、置いたあとの「相手の毒の点の数 − 自分の毒の点の数」を見て、自分の列を長く伸ばさない手を選ぶ
 * - 強さ：やさしい＝ほとんど無作為（五連だけは作らない）、ふつう＝1手先、つよい＝相手の返しまで読む
 */

import { EMPTY, BLACK, WHITE, DIRECTIONS, centerPoint, playableSquares, run } from './rules.js';
import { seeded } from './ai.js';

const RUN_PENALTY = [0, 0, 1, 4, 12];       // 置いた石を通る列の長さ（1・2・3・4）ごとの減点。長い列は、あとで自分の毒の点になる
const STRONG_WIDTH = 8;
const EASY_SENSIBLE = 0.25;

// sq に color を置いたとき、方向 d の列の長さ（置く石を含む）
function lengthAlong(board, size, sq, color, [dr, dc], wrap) {
    const ahead = run(board, size, sq, dr, dc, color, { wrap });
    return 1 + ahead + run(board, size, sq, -dr, -dc, color, { wrap, limit: size - 1 - ahead });
}

export function makesFive(board, size, sq, color, wrap = false) {
    return DIRECTIONS.some(dir => lengthAlong(board, size, sq, color, dir, wrap) >= 5);
}

// color が置くと五連になる、空きの点の数
function poisonCount(board, size, color, wrap) {
    let n = 0;
    for (let sq = 0; sq < board.length; sq++) if (board[sq] === EMPTY && makesFive(board, size, sq, color, wrap)) n++;
    return n;
}

// color が置いたあとの盤の見積もり（color から見て大きいほどよい）
function balance(board, size, color, wrap) {
    return poisonCount(board, size, 3 - color, wrap) - poisonCount(board, size, color, wrap);
}

function shapePenalty(board, size, sq, color, wrap) {
    return DIRECTIONS.reduce((sum, dir) => sum + RUN_PENALTY[Math.min(4, lengthAlong(board, size, sq, color, dir, wrap))], 0);
}

function hash(board) {
    let h = 2166136261;
    for (let i = 0; i < board.length; i++) h = Math.imul(h ^ (board[i] + i * 3), 16777619);
    return h >>> 0;
}

// 1手先の値（置いたあとの見積もり）。置けない点（五連になる）は null
function scoreMove(board, size, sq, color, wrap) {
    if (makesFive(board, size, sq, color, wrap)) return null;
    board[sq] = color;
    const value = balance(board, size, color, wrap) * 2 - shapePenalty(board, size, sq, color, wrap);
    board[sq] = EMPTY;
    return value;
}

/**
 * 手を選ぶ。board（0 空き・1 黒・2 白）、color は手番の色
 * options：level（easy・normal・strong）、maxMs（読みを打ち切る時間）
 * 置ける点（五連にならない点）がなければ、空きの先頭に置く（負けは避けられない）。盤が埋まっていれば null
 */
export function chooseMisereMove(board, size, color, { level = 'normal', maxMs = 3000, now = () => Date.now(), field = 'plain' } = {}) {
    const wrap = field === 'torus';
    let empties = [];
    let stones = 0;
    board.forEach((c, sq) => { if (c === EMPTY) empties.push(sq); else if (c === BLACK || c === WHITE) stones++; });
    if (field === 'gravity') empties = playableSquares(board, size, field);
    if (!empties.length) return null;
    if (!stones && field !== 'gravity') return { sq: centerPoint(size), reason: 'open' };
    const work = [...board];
    const random = seeded(hash(board) ^ (stones * 2654435761));
    const safe = empties.filter(sq => !makesFive(work, size, sq, color, wrap));
    if (!safe.length) return { sq: empties[0], reason: 'forced' };
    if (level === 'easy' && random() >= EASY_SENSIBLE) return { sq: safe[Math.floor(random() * safe.length)], reason: 'random' };

    const started = now();
    const scored = safe.map(sq => ({ sq, value: scoreMove(work, size, sq, color, wrap), tie: random() }));
    scored.sort((a, b) => b.value - a.value || b.tie - a.tie);
    if (level !== 'strong') return { sq: scored[0].sq, reason: 'search', value: scored[0].value };

    // つよい：上位の手について、相手の返し（相手の1手先の値が高い上位の手）まで読み、返されたあとの自分の値で選ぶ
    let best = scored[0];
    let bestValue = -Infinity;
    for (const entry of scored.slice(0, STRONG_WIDTH)) {
        if (now() - started > maxMs) break;
        work[entry.sq] = color;
        const other = 3 - color;
        // 重力では、置いた点の上が新しく置けるようになる
        const open = field === 'gravity' ? playableSquares(work, size, field) : empties.filter(sq => sq !== entry.sq);
        const replies = open
            .map(sq => ({ sq, value: scoreMove(work, size, sq, other, wrap) }))
            .filter(r => r.value !== null)
            .sort((a, b) => b.value - a.value)
            .slice(0, STRONG_WIDTH);
        let worst = Infinity;
        for (const reply of replies) {
            work[reply.sq] = other;
            worst = Math.min(worst, balance(work, size, color, wrap) - shapePenalty(work, size, entry.sq, color, wrap) / 2);
            work[reply.sq] = EMPTY;
        }
        // 相手に置ける点がなければ、相手は五連を作るしかない（こちらの勝ち）
        if (!replies.length) worst = Infinity;
        work[entry.sq] = EMPTY;
        if (worst > bestValue || (worst === bestValue && entry.tie > best.tie)) {
            bestValue = worst;
            best = entry;
        }
    }
    return { sq: best.sq, reason: 'search', value: bestValue };
}
