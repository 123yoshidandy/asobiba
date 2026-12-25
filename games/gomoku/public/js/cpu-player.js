/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤と手番。隠す情報はない）だけを見て決める
 * 読みは ai.js。乱数はゲームのものを使わず、盤から作ったシードを使う（同じ局面なら同じ手）
 *
 * 強さ
 * - やさしい：ほとんどは、空いている点から無作為に打つ（五も四も見ない）。ごく一部（2.5%）だけ、五は逃さず、相手の四はときどき見落とし、よさそうな手の中から乱数で選ぶ
 * - ふつう：五・四の止め、短い VCF（四の連続で勝つ筋）、3手先までの αβ 探索。ただし、ときどき読まずに打つ（五と四の止めは守る。ヒントは見落とさない）
 * - つよい：長い VCF、6手先までの αβ 探索。相手に VCF が残る手を避ける
 * スワップ（view.swap）：後手のとき、黒の最初の1手が中央に近ければ（中央から盤の幅の1/5以内）色を入れ替える。先手のときは、中央を避けて斜めにずらした点から始める
 * 秩序と混沌（variant が order）：読みは order.js。手番の役は色（toPlay）で決まる（黒が秩序）
 * 逆ルール（variant が misere）：読みは ai-misere.js（五連を作らず、置ける手の予備を多く残す）
 * 特別な手（view.special）：札を使うかは ai-special.js で決め、使わなければふつうに打つ
 * 持ち時間があるときは、残りの時間から1手に使う時間を決め（clock.js の cpuBudget）、読みをその時間で打ち切る（時間切れにならない）
 */

import { chooseMove, normalizeLevel } from './ai.js';
import { chooseMisereMove } from './ai-misere.js';
import { chooseTrioMove } from './ai-trio.js';
import { chooseCard } from './ai-special.js';
import { chooseOrderMove } from './order.js';
import { EMPTY, centerPoint } from './rules.js';
import { createGameView } from './game-view.js';
import { cpuBudget } from './clock.js';

export { normalizeLevel };
export const CPU_LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_NAMES = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
const MAX_MS = 8000;      // 安全弁。ふつうは読みの手数で終わる
const THINK_SHARE = 0.7;  // 1手の時間のうち、読みに使う割合（残りは手を見せる間・やり取りの分）

export const isCpuTurn = (game) => game.actors().some(seat => game.players[seat]?.isCPU);

export const cpuSeat = (game) => game.actors().find(seat => game.players[seat]?.isCPU);

// 持ち時間があるとき、CPU（手番の席）がこの1手に使ってよい時間。時計なしは null
// 残りの手数は、30手から打った手数の半分を引いて見込む（少なくとも12手）
export function clockBudget(view) {
    const clock = view.clock;
    if (!clock || clock.running === null || clock.running === undefined) return null;
    const moves = Math.max(12, Math.round(30 - view.moveNumber / 4));
    return cpuBudget(clock.config, clock.sides[clock.running], { moves });
}

// 読みを打ち切る時間
const thinkMs = (view) => {
    const budget = clockBudget(view);
    return budget === null ? MAX_MS : Math.max(10, Math.min(MAX_MS, Math.floor(budget * THINK_SHARE)));
};

// スワップで、黒の最初の1手が中央に近い（黒が有利そうな）か
export function isStrongOpening(sq, size, field = 'plain') {
    // 端がつながる盤はどの点も同じなので、黒の最初の1手はいつも有利。重力では、真ん中に近い列かで見る
    if (field === 'torus') return true;
    if (field === 'gravity') return Math.abs((sq % size) - (size - 1) / 2) <= Math.floor(size / 5) + 0.5;
    const center = centerPoint(size);
    const near = Math.floor(size / 5);
    return Math.max(Math.abs(Math.floor(sq / size) - Math.floor(center / size)), Math.abs((sq % size) - (center % size))) <= near;
}

// スワップのとき、先手の CPU が打つ最初の点（中央から斜めに、有利と見なす範囲のすぐ外までずらす。どちらの色でも極端に有利にならないように）
export function swapOpening(size, field = 'plain', board = null) {
    const center = centerPoint(size);
    const d = Math.floor(size / 5) + 1;
    if (field === 'gravity') return (size - 1) * size + Math.min(size - 1, (center % size) + d + 1);
    let sq = (Math.floor(center / size) + d) * size + (center % size) + d;
    while (board && board[sq] !== EMPTY) sq++;  // 穴なら隣へ
    return sq;
}

// slip：ふつうの見落としをするか（ヒントは false）
export function decide(view, level = 'normal', { slip = true } = {}) {
    if (view.over || !view.myTurn) return null;
    if (view.variant === 'order') {
        const choice = chooseOrderMove(view.board, view.toPlay === 1 ? 'order' : 'chaos', { level: normalizeLevel(level), slip });
        return choice ? { type: 'move', ...choice } : null;
    }
    const maxMs = thinkMs(view);
    if (view.trio) {
        const gone = view.vanishNext?.[view.current] ?? null;
        const board = [...view.board];
        if (gone !== null) board[gone] = EMPTY;
        const choice = chooseTrioMove(board, view.size, view.toPlay, { level: normalizeLevel(level), field: view.field, banned: gone });
        return choice ? { type: 'move', sq: choice.sq } : null;
    }
    if (view.canSwap && isStrongOpening(view.history[0], view.size, view.field)) return { type: 'swap' };
    if (view.swap && view.moveNumber === 0) return { type: 'move', sq: swapOpening(view.size, view.field, view.board) };
    if (view.variant === 'misere') {
        const choice = chooseMisereMove(view.board, view.size, view.toPlay, { level, maxMs, field: view.field });
        return choice ? { type: 'move', sq: choice.sq } : null;
    }
    const card = chooseCard(view, normalizeLevel(level), { slip });
    if (card) return card;
    // 消える石：置くと先に消える自分の石を除いた盤で読む（その点には置けないので、選んだらもとの盤で読み直す）
    const gone = view.vanishNext?.[view.current] ?? null;
    if (gone !== null) {
        const board = [...view.board];
        board[gone] = EMPTY;
        const choice = chooseMove(board, view.size, view.toPlay, { level, maxMs, field: view.field, slip });
        if (choice && choice.sq !== gone) return { type: 'move', sq: choice.sq };
    }
    const choice = chooseMove(view.board, view.size, view.toPlay, { level, maxMs, field: view.field, slip, renju: view.variant === 'renju', caro: view.variant === 'caro' });
    return choice ? { type: 'move', sq: choice.sq } : null;
}

// CPU の番なら1つ進める。進めたら true
// elapsed：持ち時間があるとき、この手番に CPU がかけた時間（考える前までの分。考えた時間は足して記録する）
export function runCpuStep(game, { elapsed = 0 } = {}) {
    const seat = cpuSeat(game);
    if (seat === undefined) return false;
    const view = createGameView(game, seat);
    const started = Date.now();
    let command = null;
    try {
        command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    } catch (error) {
        console.error(error);
    }
    return applyDecision(game, seat, command, elapsed + (Date.now() - started));
}

// 決めた操作を送る。時間を使い切っていたら時間切れで終える。決められなかった・断られたときは、空いている点に置いて進める
export function applyDecision(game, seat, command, elapsed = 0) {
    if (game.isFlagged(elapsed)) return game.timeout(game.clockSeat(), elapsed);
    if (command && game.applyCommand(seat, command, elapsed)) return true;
    const free = game.moves()[0] ?? -1;
    return free >= 0 && game.applyCommand(seat, { type: 'move', sq: free, ...(game.variant === 'order' ? { stone: 1 } : {}) }, elapsed);
}

// ヒント：人の手番に、ふつうの読み（見落としなし）が選ぶ手を返す。盤は全員に見えているので、隠す情報はない
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    const view = createGameView(game, seat);
    if (view.over || !view.myTurn) return null;
    // ヒントは持ち時間に関係なく、いつもと同じだけ読む
    return decide({ ...view, clock: null }, 'normal', { slip: false });
}
