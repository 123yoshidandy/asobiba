/**
 * CPU の判断（DOM に依存しない）
 * ブロックスには隠す情報がないので、盤をそのまま見る。ゲームの乱数は使わない（使うと記録の再現がずれる）
 * 迷いは、ゲームが持つ cpuSalt と手数から作った別の乱数で決める
 *
 * ふつう：置ける手をすべて試し、「ピースの大きさ・自分の置ける角の増え方・相手の置ける角を塞いだ数・序盤は盤の中央へ」を点にして選ぶ
 *        5マスのピースを先に使い、終盤は大きいものから置く。置き方の良さは大きく見誤る（ヒントは見誤らない）。4色目（3人のとき）は、相手の角を塞ぐことだけを考える
 * つよい：ふつうと同じ見積もり（見誤りなし）に、終盤（残り10個以下）の先読み（自分のピースを大きい順に置き続けて置けるマスの数）を足す
 * やさしい：1割ほどだけふつうの手を選び、あとは置ける手からでたらめに選ぶ
 */

import { createRandom } from './random.js';
import { SHARED, anchors, placedCells, legalMoves, sizeOf } from './game.js';
import { pieceOf, triOfBoard, triReach, triGeometry } from './trigon.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
const EASY_SENSIBLE = 0.1;

// 強さの名前を今の3つへ読み替える（保存・設定から読むとき）。知らない名前は normal
export const normalizeLevel = createNormalizeLevel();

// 見積もりの重み。sample：詳しく調べる手の数の上限（大きいピースから）、size：ピースの大きさ、gain：自分の起点の増え方、mine：自分の起点の数、block：相手の起点を塞いだ数
// rolloutAt・rolloutTop・rollout：終盤の先読み（残りのピースの数・調べる手の数・重み）
export const TUNE = {
    // hint：ヒントの打ち方（見誤りなし）。normal の noise：置き方ごとの良さの見誤り（0〜この値の点を足して比べる）
    hint: { sample: 400, size: 4, gain: 1.2, mine: 0.3, block: 1.4 },
    normal: { sample: 400, size: 4, gain: 1.2, mine: 0.3, block: 1.4, noise: 18 },
    // 終盤（残り10個以下）は、上位6手のあとに自分のピースを大きい順に置き続けて置けるマスの数も見る（rollout）
    strong: { sample: 400, size: 4, gain: 1.2, mine: 0.3, block: 1.4, rolloutAt: 10, rolloutTop: 6, rollout: 1.5 }
};

// 三角の盤の重み（起点の数が四角の盤より多いので、小さくする）
export const TRI_TUNE = {
    hint: { sample: 240, size: 4, gain: 0.5, mine: 0.15, block: 0.6 },
    normal: { sample: 240, size: 4, gain: 0.5, mine: 0.15, block: 0.6, noise: 14 },
    strong: { sample: 240, size: 4, gain: 0.5, mine: 0.15, block: 0.6, rolloutAt: 9, rolloutTop: 6, rollout: 1.5 }
};

// 置いたあとの盤で、色ごとの起点の数を数える
function anchorCount(board, color, first, starts) {
    return anchors(board, color, first, starts).length;
}

// 自分の手だけを大きいピースから順に置き続けたとき、置けるマスの数（終盤の見積もり）
export function rolloutSquares(board, color, pieces) {
    const size = triOfBoard(board)?.width ?? sizeOf(board);
    const b = [...board];
    let rest = pieces.slice();
    let total = 0;
    for (;;) {
        const moves = legalMoves(b, color, rest, false);
        if (!moves.length) return total;
        let best = moves[0];
        for (const m of moves) if (pieceOf(m.piece).size > pieceOf(best.piece).size) best = m;
        placedCells(best.piece, best.orient, best.x, best.y).forEach(([x, y]) => { b[y * size + x] = color; });
        rest = rest.filter(p => p !== best.piece);
        total += pieceOf(best.piece).size;
    }
}

// その色の味方と相手の色
function sides(game, color) {
    const owner = game.owners[color];
    const seat = game.seatOf(color);
    const friends = owner === SHARED ? [] : game.colors.map((_, i) => i).filter(i => game.owners[i] === owner);
    const enemies = game.colors.map((_, i) => i).filter(i => !friends.includes(i) && i !== color && game.owners[i] !== SHARED && game.owners[i] !== seat && !game.colors[i].out);
    return { friends: owner === SHARED ? [] : friends, enemies };
}

function normalScore(game, color, move, before, enemyBefore, tune) {
    const board = [...game.board];
    const cells = placedCells(move.piece, move.orient, move.x, move.y);
    cells.forEach(([x, y]) => { board[y * game.size + x] = color; });
    const center = (game.size - 1) / 2;
    const { friends, enemies } = sides(game, color);
    const shared = game.owners[color] === SHARED;
    const size = pieceOf(move.piece).size;
    const tri = game.trigon ? triGeometry(game.trigon) : null;
    const left = game.colors[color].pieces.length;
    let score = 0;
    if (!shared) {
        score += size * tune.size;
        const mine = anchorCount(board, color, false);
        score += (mine - before) * tune.gain + mine * tune.mine;
        // 序盤は中央へ伸ばす
        if (left > (tri ? 15 : 14)) {
            const reach = tri ? Math.min(...cells.map(([x, y]) => triReach(tri, x, y))) * 1.6
                : Math.min(...cells.map(([x, y]) => Math.abs(x - center) + Math.abs(y - center)));
            score -= reach * 0.8;
        }
        // 味方の色の角も塞がない
        friends.filter(f => f !== color).forEach(f => { score -= Math.max(0, enemyBefore[f] - anchorCount(board, f, game.isFirst(f), game.startsFor(f))) * 0.8; });
        // 最後に1マスを残せると、上級の得点法で+5点
        if (game.options.scoring === 'advanced' && (move.piece === 'I1' || move.piece === 't1') && left > 1) score -= 3;
    }
    enemies.forEach(e => { score += Math.max(0, enemyBefore[e] - anchorCount(board, e, game.isFirst(e), game.startsFor(e))) * (shared ? 2 : tune.block); });
    return score;
}

// CPU の席 seat が次に打つ操作
export function chooseCommand(game, seat, level = game.players[seat].cpuLevel ?? 'normal', hint = false) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    const color = game.current;
    const moves = game.movesFor(color);
    if (!moves.length) return null;
    const random = createRandom((game.cpuSalt ^ Math.imul(game.commands.length + 1, 0x9E3779B1)) >>> 0);
    const command = (m) => ({ type: 'place', piece: m.piece, orient: m.orient, x: m.x, y: m.y });
    level = normalizeLevel(level);
    // やさしい：1割ほどはふつうの手。あとは置ける手から一様にでたらめに
    if (level === 'easy') {
        if (random() >= EASY_SENSIBLE) return command(moves[Math.floor(random() * moves.length)]);
        level = 'normal';
    }
    const tune = (game.trigon ? TRI_TUNE : TUNE)[hint ? 'hint' : level];
    // 大きいピースから、調べる数を絞る（同じ大きさの中では、並びを迷いでばらす）
    const ranked = moves.map(m => ({ m, k: pieceOf(m.piece).size * 10 + random() })).sort((a, b) => b.k - a.k).slice(0, tune.sample).map(x => x.m);
    const before = anchorCount(game.board, color, game.isFirst(color), game.startsFor(color));
    const enemyBefore = game.colors.map((c, i) => (c.out ? 0 : anchorCount(game.board, i, game.isFirst(i), game.startsFor(i))));
    let scored = ranked.map(m => ({ m, s: normalScore(game, color, m, before, enemyBefore, tune) + random() * (tune.noise || 0.01) }));
    // つよい：終盤は、上位の手のあとに自分のピースをどれだけ置けるかも見る
    const left = game.colors[color].pieces.length;
    if (tune.rolloutAt && left <= tune.rolloutAt && game.owners[color] !== SHARED && !game.isFirst(color)) {
        scored.sort((a, b) => b.s - a.s);
        scored = scored.slice(0, tune.rolloutTop).map(x => {
            const board = [...game.board];
            placedCells(x.m.piece, x.m.orient, x.m.x, x.m.y).forEach(([cx, cy]) => { board[cy * game.size + cx] = color; });
            const pieces = game.colors[color].pieces.filter(p => p !== x.m.piece);
            return { m: x.m, s: x.s + tune.rollout * (pieceOf(x.m.piece).size + rolloutSquares(board, color, pieces)) };
        });
    }
    return command(scored.reduce((a, b) => (b.s > a.s ? b : a)).m);
}

// ヒント：人の番に、おすすめの置き方（盤はすべて見えている）。手は打たない
export function suggest(game, seat) {
    return chooseCommand(game, seat, 'normal', true);
}

export function nextCpuSeat(game) {
    const seat = game.actors()[0];
    return seat !== undefined && game.players[seat].isCPU ? seat : null;
}

export function isCpuTurn(game) {
    return !game.isOver() && nextCpuSeat(game) !== null;
}

// CPU の1手を打つ。断られたら、置ける手の最初のもので必ず進める
export function runCpuStep(game, seat = nextCpuSeat(game), level) {
    if (seat === null || seat === undefined) return null;
    const command = chooseCommand(game, seat, level);
    if (command && game.applyCommand(seat, command)) return command;
    const fallback = game.movesFor(game.current, { limit: 1 })[0];
    if (fallback) {
        const c = { type: 'place', ...fallback };
        if (game.applyCommand(seat, c)) return c;
    }
    return null;
}
