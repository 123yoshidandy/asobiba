/**
 * 特別な手を CPU が使うかを決める（DOM に依存しない）。使わないときは null（ふつうの読みで打つ）
 * ふつうの手と札を使う手を、同じ浅さの読み（engine.js）で比べて、十分に良くなるときに使う
 * やさしいは、ときどき適当に使う。ふつうは読みが浅く、見落とすことがある
 */

import { analyze, WIN } from './engine.js';
import { applyMove, colorOf, legalMoves, other, sizeOf, countStones } from './rules.js';
import { anywhereSquares, cornersOf, withShields, SHIELD } from './special.js';

const EASY_RATE = 0.12;
const CONF = {
    normal: { depth: 2, exact: 8, gain: 70, look: 0.6 },
    strong: { depth: 3, exact: 11, gain: 40, look: 1 }
};
const SKIP_WIDTH = 8;   // 1回休みで、2手目を調べる1手目の数
const HOLD = { empties: 16, gain: 120 };   // 好きな所は終盤ほど強いので、早いうちは大きく良くなるときだけ使う

// after（color が打ったあと、相手の番）の、color から見た点
function after(board, color, conf, misere = false) {
    const empties = board.filter(s => s === 0).length;
    const opt = { depth: conf.depth, exact: conf.exact, exactLimit: 300000, misere };
    const reply = analyze(board, other(color), opt).scored;
    if (reply.length) return -Math.max(...reply.map(r => r.score));
    const again = analyze(board, color, opt).scored;
    if (again.length) return Math.max(...again.map(r => r.score));
    return final(board, color, empties);
}

function final(board, color) {
    const { black, white } = countStones(board);
    const d = color === 1 ? black - white : white - black;
    return d > 0 ? WIN + d : d < 0 ? -WIN + d : 0;
}

// 札の手の候補と点。{ sq, score }
function cardMoves(board, color, card, conf, moves) {
    const size = sizeOf(board);
    if (card === 'anywhere') {
        return anywhereSquares(board, size).map(sq => {
            const { board: next, flips } = applyMove(board, sq, color);
            if (!flips.length) next[sq] = color;
            return { sq, score: after(next, color, conf) };
        });
    }
    if (card === 'shield') {
        return moves.map(sq => {
            const next = applyMove(board, sq, color).board;
            next[sq] = color | SHIELD;
            return { sq, score: after(next, color, conf) };
        });
    }
    const corners = cornersOf(size);
    const firsts = moves.filter(sq => !corners.includes(sq)).map(sq => ({ sq, board: applyMove(board, sq, color).board }));
    if (firsts.length > SKIP_WIDTH) {
        firsts.forEach(f => { f.first = after(f.board, color, conf); });
        firsts.sort((a, b) => b.first - a.first || a.sq - b.sq);
    }
    return firsts.slice(0, SKIP_WIDTH).map(({ sq, board: next }) => {
        const seconds = legalMoves(next, color).filter(s => !corners.includes(s));
        const score = seconds.length
            ? Math.max(...seconds.map(s => after(applyMove(next, s, color).board, color, conf)))
            : after(next, color, conf);
        return { sq, score };
    });
}

const bestOf = (list) => list.reduce((best, x) => (!best || x.score > best.score ? x : best), null);

export function chooseCard(view, level, random) {
    const card = view.special?.usable ? view.special.cards[view.current] : null;
    if (!card || view.misere) return null;
    const color = colorOf(view.current, view.blackSeat ?? 0);
    const board = withShields(view.board, view.shields);
    const moves = view.moves ?? [];
    const command = (sq) => ({ type: 'move', sq, card });
    if (level === 'easy') {
        const list = view.special.squares;
        return random() < EASY_RATE && list?.length ? command(list[Math.floor(random() * list.length)]) : null;
    }
    const conf = CONF[level] ?? CONF.normal;
    if (random() >= conf.look) return null;
    const normal = bestOf(moves.map(sq => ({ sq, score: after(applyMove(board, sq, color).board, color, conf) })));
    const special = bestOf(cardMoves(board, color, card, conf, moves));
    if (!normal || !special) return null;
    const decided = Math.abs(normal.score) > WIN / 2 || Math.abs(special.score) > WIN / 2;
    const gain = special.score - normal.score;
    // 読み切った局面では、負けが勝ち・引き分けになるか、石の差が4つ以上増えるとき
    const worth = decided
        ? (Math.sign(Math.trunc(special.score / 1000)) > Math.sign(Math.trunc(normal.score / 1000)) || (gain >= 4 && Math.abs(special.score) > WIN / 2 && Math.abs(normal.score) > WIN / 2))
        : gain >= (card === 'anywhere' && board.filter(s => s === 0).length > HOLD.empties ? HOLD.gain : conf.gain);
    // 盤が残り少ないときは、良くなるなら使い切る
    const last = board.filter(s => s === 0).length <= 6 && gain > 0;
    return worth || last ? command(special.sq) : null;
}
