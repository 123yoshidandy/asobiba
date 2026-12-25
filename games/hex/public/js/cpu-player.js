/**
 * CPU の判断（DOM に依存しない）
 * 逆ヘックス（view.rex）は、rex.js の試し打ちで選ぶ
 *
 * CPU は自分の席のビュー（盤・手番・スワップできるか）だけを見て決める。目隠しでは、ビューに相手の隠れた石がないので、知っている石だけで考える。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。最短経路の距離の差で評価し、深さと候補の数で打ち切る。時間は使わない）
 * - やさしい：ほとんど空きマスからの無作為（読まない）。1割強だけ、評価の高い手に点の大きな迷いを足して指す
 * - ふつう：1手読み。双方の道の近くのマスを全部評価し（自分の2つの辺のつながりが進む手・相手の道を塞ぐ手が高い）、見積もりの大きなぶれを足して選ぶ。
 *   良い手ほど選びやすく、とても悪い手はあまり選ばない。1手でつながるなら必ずつなぎ、置いた直後に相手がつなげられるマスは選ばない
 * - つよい：4手読み（自分・相手・自分・相手）。候補は双方の最短経路に近いマスの上位だけ
 *
 * スワップ（ルールがあるとき）
 * - 後手のとき：1手目の石の有利さ（評価の差）が SWAP_LINE 以上ならスワップする。やさしいは、半分ほどの確率で気まぐれにする
 * - 先手のとき：スワップされない範囲で一番有利な1手目を選ぶ（中央の強い手は、スワップされて損をする）。スワップなしなら、中央
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, evaluate, WIN } from './engine.js';
import { RED, colorOf, legalMoves, isConnected, geometryOf } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';
import { chooseRexMove, openingOrder } from './rex.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 1, noise: 40, sensible: 0.12 },
    // noise：評価に足すぶれの大きさ（石1個分の差が 10）。safe：相手が次の1手でつなげられるマスを除く
    normal: { depth: 1, rootLimit: 40, noise: 110, safe: true },
    strong: { depth: 4, rootLimit: 12, breadth: { 4: 12, 3: 8, 2: 6 }, noise: 0 }
};
// スワップする1手目の有利さ（赤から見た評価の差）。これ以上なら、後手はスワップする
export const SWAP_LINE = 8;
// 旧い強さの id を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;


// 赤の石が1つだけの盤で、その石の有利さ（赤から見た評価。青の番）
const advantageOf = (board) => evaluate(Int8Array.from(board), RED);

// スワップありの先手の1手目：有利さが SWAP_LINE 未満のマスのうち、一番有利なもの（同じ有利さなら、乱数で選ぶ）
function fairOpening(view, random) {
    const board = Int8Array.from(view.board);
    let best = -Infinity;
    let pool = [];
    for (const sq of legalMoves(board)) {
        board[sq] = RED;
        const adv = evaluate(board, RED);
        board[sq] = 0;
        if (adv >= SWAP_LINE) continue;
        if (adv > best) {
            best = adv;
            pool = [sq];
        } else if (adv === best) pool.push(sq);
    }
    return pool.length ? pool[Math.floor(random() * pool.length)] : geometryOf(view.board).center;
}

export function shouldSwap(view, level = 'normal', random = cpuRandom(view)) {
    if (!view.canSwap) return false;
    if (normalizeLevel(level) === 'easy') return random() < 0.5;
    // 逆ヘックスは、1手目のマスが良い方の半分ならスワップする
    if (view.rex) {
        const order = openingOrder(view.board, random);
        return order.indexOf(view.board.findIndex(Boolean)) < order.length / 2;
    }
    return advantageOf(view.board) >= SWAP_LINE;
}

export function think(view, level = 'normal') {
    const opt = LEVELS[normalizeLevel(level)];
    return analyze(view.board, colorOf(view.current, view.redSeat ?? 0), opt);
}

// color が次の1手でつなげられるか
const canConnect = (board, color) => legalMoves(board).some(sq => {
    const next = [...board];
    next[sq] = color;
    return isConnected(next, color);
});

// 置いた直後に相手がつなげられるマスを除く（どこに置いても負けるときは、そのまま返す）
function withoutLosing(view, scored) {
    const color = colorOf(view.current, view.redSeat ?? 0);
    const safe = scored.filter(({ sq }) => {
        const board = [...view.board];
        board[sq] = color;
        return !canConnect(board, 3 - color);
    });
    return safe.length ? safe : scored;
}

// 置くマス（なければ null）
export function chooseMove(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (!view.moves?.length) return null;
    if (view.rex) {
        // スワップありの先手の1手目は、良さが真ん中あたりのマス
        if (view.ply === 0 && view.swapEnabled && level !== 'easy') {
            const order = openingOrder(view.board, random);
            return order[Math.ceil(order.length / 2)];
        }
        return chooseRexMove(view.board, colorOf(view.current, view.redSeat ?? 0), level, random);
    }
    if (view.ply === 0) return view.swapEnabled ? (level === 'easy' ? view.moves[Math.floor(random() * view.moves.length)] : fairOpening(view, random)) : geometryOf(view.board).center;
    if (level === 'easy' && random() >= opt.sensible) {
        // 読まずに、空きマスから無作為に選ぶ
        return view.moves[Math.floor(random() * view.moves.length)];
    }
    let { scored } = think(view, level);
    if (!scored.length) return view.moves[0];
    if (opt.safe && !scored.some(({ score }) => score > WIN / 2)) scored = withoutLosing(view, scored);
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ sq, score }) => {
        const decided = Math.abs(score) > WIN / 2;
        const value = score + (decided ? 0 : random() * (opt.noise ?? 0));
        if (value > bestScore) {
            bestScore = value;
            best = sq;
        }
    });
    return best;
}

export function decide(view, level = 'normal') {
    if (view.canSwap && shouldSwap(view, level)) return { type: 'swap' };
    const sq = chooseMove(view, level);
    return sq === null ? null : { type: 'place', sq };
}

// 人の席のおすすめの手（ヒント）。CPU（つよい）と同じ読みを、その席のビューで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || game.current !== seat) return null;
    return decide(createGameView(game, seat), 'strong');
}

// CPU の番なら1手打つ。打てたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    if (command && game.applyCommand(seat, command)) return true;
    const fallback = view.moves[0];
    return fallback !== undefined && game.applyCommand(seat, { type: 'place', sq: fallback });
}
