/**
 * 3人の五目並べの CPU（DOM に依存しない）
 * 2人の読み（ai.js）は使わず、点ごとの値で1手を選ぶ。相手は2人（すぐ次に打つ人と、そのあとの人）で、次の人の並びを重く見る
 * 値は、その点を含む5マスの枠のうち、1色だけが入っている枠の石の数で決める（飛びも数えられる）
 * 乱数は盤から作るシードだけ（同じ局面なら同じ手）
 *
 * やさしい：ほとんどは石の近くに無作為（自分の五だけは、ときどき逃さない）
 * ふつう：自分の五は逃さない。相手の四はときどき見落とし、ほかの値は大きくぶれる（3割は読まずに打つ）
 * つよい：ぶれなし。上位の手のうち、次の人に「五にできる点が2つ以上」の形を許す手を避ける
 */

import { BLACK, WHITE, RED, EMPTY, DIRECTIONS, centerPoint, playableSquares, winningLine } from './rules.js';
import { createRandom } from './random.js';

export const TRIO_COLORS = [BLACK, WHITE, RED];          // 打つ順
export const nextColor = (color) => TRIO_COLORS[(TRIO_COLORS.indexOf(color) + 1) % 3];

// 枠にすでにある石の数（0〜4）ごとの値。自分 → 次の人を止める → その次の人を止める、の順に重い
const OWN = [1, 12, 90, 700, 10_000_000];
const NEXT = [0, 6, 50, 600, 1_000_000];
const LAST = [0, 4, 30, 300, 100_000];

// sq を含む5マスの枠ごとに、色ごとの「枠の中の石の数」を weights の値にして足す
function pointValue(board, size, sq, color, weights, wrap) {
    const r = Math.floor(sq / size);
    const c = sq % size;
    let total = 0;
    for (const [dr, dc] of DIRECTIONS) {
        for (let start = -4; start <= 0; start++) {
            let count = 0;
            let ok = true;
            for (let i = 0; i < 5 && ok; i++) {
                let y = r + (start + i) * dr;
                let x = c + (start + i) * dc;
                if (wrap) {
                    y = (y + size) % size;
                    x = (x + size) % size;
                } else if (y < 0 || y >= size || x < 0 || x >= size) {
                    ok = false;
                    break;
                }
                const v = board[y * size + x];
                if (v === color) count++;
                else if (v !== EMPTY) ok = false;
            }
            if (ok) total += weights[count];
        }
    }
    return total;
}

// 石から2マス以内の置ける点（石がなければ真ん中の近く）
function candidates(board, size, field) {
    const playable = playableSquares(board, size, field);
    const near = playable.filter(sq => {
        const r = Math.floor(sq / size);
        const c = sq % size;
        for (let dy = -2; dy <= 2; dy++) {
            for (let dx = -2; dx <= 2; dx++) {
                let y = r + dy;
                let x = c + dx;
                if (field === 'torus') {
                    y = (y + size) % size;
                    x = (x + size) % size;
                } else if (y < 0 || y >= size || x < 0 || x >= size) continue;
                const v = board[y * size + x];
                if (TRIO_COLORS.includes(v)) return true;
            }
        }
        return false;
    });
    if (near.length) return near;
    const center = centerPoint(size);
    return playable.includes(center) ? [center] : playable;
}

const wins = (board, size, sq, color, wrap) => {
    board[sq] = color;
    const line = winningLine(board, size, sq, { wrap });
    board[sq] = EMPTY;
    return line !== null;
};

// その色が、次の1手で「五にできる点が2つ以上」の形を作れるか
function canFork(board, size, color, field) {
    const wrap = field === 'torus';
    for (const sq of candidates(board, size, field)) {
        if (pointValue(board, size, sq, color, [0, 0, 0, 1, 0], wrap) === 0) continue;   // 四ができない点は見ない
        board[sq] = color;
        let points = 0;
        for (const other of playableSquares(board, size, field)) {
            if (wins(board, size, other, color, wrap) && ++points >= 2) break;
        }
        board[sq] = EMPTY;
        if (points >= 2) return true;
    }
    return false;
}

export function chooseTrioMove(source, size, color, { level = 'normal', field = 'plain', banned = null } = {}) {
    const board = [...source];
    const wrap = field === 'torus';
    let list = candidates(board, size, field).filter(sq => sq !== banned);
    if (!list.length) list = playableSquares(board, size, field).filter(sq => sq !== banned);
    if (!list.length) return null;
    let seed = color;
    board.forEach((v, sq) => { if (v) seed = Math.imul(seed ^ (sq * 7 + v), 16777619) >>> 0; });
    const random = createRandom(seed);
    const pick = (from) => ({ sq: from[Math.floor(random() * from.length)] });

    if (level === 'easy' && random() < 0.85) return pick(list);

    const next = nextColor(color);
    const last = nextColor(next);
    const noise = level === 'strong' ? 0 : level === 'normal' ? 1.6 : 2.5;
    const center = centerPoint(size);
    // ふつうは、ときどき相手の四を見落とす（もう1人の相手が止めるかもしれないので、すぐには負けない）
    const careless = level === 'normal' && random() < 0.45;
    const seen = (weights) => (careless ? weights.map((w, k) => (k === 4 ? 0 : w)) : weights);
    const scored = list.map(sq => {
        let value = pointValue(board, size, sq, color, OWN, wrap)
            + pointValue(board, size, sq, next, seen(NEXT), wrap)
            + pointValue(board, size, sq, last, seen(LAST), wrap)
            - Math.abs(Math.floor(sq / size) - Math.floor(center / size)) - Math.abs((sq % size) - (center % size));
        // 五と四の止め（大きい値）は、ぶれても順が変わらない
        if (noise && value < 50_000) value *= 1 + (random() - 0.5) * noise;
        return { sq, value };
    }).sort((a, b) => b.value - a.value);

    // ふつうは、ときどき読まずに打つ（五と四の止めは守る）
    if (level === 'normal' && scored[0].value < 50_000 && random() < 0.3) return pick(list);

    if (level === 'strong' && scored[0].value < 50_000) {
        for (const item of scored.slice(0, 6)) {
            board[item.sq] = color;
            const risky = canFork(board, size, next, field);
            board[item.sq] = EMPTY;
            if (!risky) return { sq: item.sq };
        }
    }
    return { sq: scored[0].sq };
}
