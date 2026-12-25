/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番・動かせる手。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。駒の数・前進度・守り・抜けた駒で評価し、深さで打ち切る。時間は使わない）
 * - やさしい：ほとんど動かせる手からの無作為（読まない）。1割強だけ、1手読みで指す
 * - ふつう：2手読み（自分・相手）。評価に小さな迷いを足す。ただし見落としがある（よく点を使わず、負けが決まらない手から
 *   無作為に選ぶ。勝ちが読めたときは読みに任せる）
 * - つよい：深く読む（8×8 は5手、6×6 は6手。取る手だけは葉でさらに読む）。迷いなし
 *
 * 先後の入れ替えがある対局（swapEnabled）。偏りがあるのは 6×6 の桂馬跳びだけなので、そこだけ特別に扱う
 * - 先手の1手目：勝率が五分に近い手（FAIR_FIRST）から選ぶ（やさしいは無作為）
 * - 後手：先手がはっきり有利な1手目（SWAP_FIRST）なら入れ替える（やさしいは、気まぐれに半分）。ほかの盤と動きでは入れ替えない
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, WIN } from './engine.js';
import { colorOf } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
const DEPTH_STRONG = { 6: 6, 8: 5 };
// 桂馬跳びは手が多いので、8×8 は1手浅くする（1手の時間を抑える）
const DEPTH_KNIGHT = { 6: 6, 8: 4 };
export const LEVELS = {
    easy: { depth: 1, noise: 30, sensible: 0.04 },
    // slip：読みの良し悪しを使わず、負けが決まらない手から無作為に選ぶ割合
    normal: { depth: 2, noise: 14, slip: 0.6 },
    strong: { depth: 5, noise: 0, exact: false }
};
// 旧い強さの id を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

// 読む深さ（つよいは盤が小さいほど深く）
const depthFor = (level, size, knight) => (level === 'strong' ? (knight ? DEPTH_KNIGHT : DEPTH_STRONG)[size] ?? LEVELS.strong.depth : LEVELS[level].depth);

export function think(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    return analyze(view.board, view.size, colorOf(view.current, view.orangeSeat ?? 0), { depth: depthFor(level, view.size, view.knight), exact: opt.exact ?? true, knight: view.knight === true });
}

// 6×6 の桂馬跳びの1手目 [動かす前, 後]（左半分。右半分は左右を折り返す）。
// つよいどうし（最善に近い手をばらして各40局以上）の先手の勝率は、FAIR_FIRST が 44〜53%、SWAP_FIRST が 55〜75%
export const FAIR_FIRST = [[24, 20], [25, 12], [31, 18], [30, 19]];
export const SWAP_FIRST = [[26, 18], [26, 22], [32, 19], [25, 21]];
const mirrored = (sq) => sq - (sq % 6) + (5 - (sq % 6));
const inList = (list, { from, to }) => list.some(([f, t]) => (f === from && t === to) || (mirrored(f) === from && mirrored(t) === to));
const unfairBoard = (view) => view.knight === true && view.size === 6;

export function shouldSwap(view, level = 'normal', random = cpuRandom(view)) {
    if (!view.canSwap || !unfairBoard(view) || !view.lastMove) return false;
    if (normalizeLevel(level) === 'easy') return random() < 0.5;
    return inList(SWAP_FIRST, view.lastMove);
}

// 入れ替えのある 6×6 の桂馬跳びの1手目（ふつう・つよい）
function fairOpening(view, random) {
    const list = view.moves.filter(m => inList(FAIR_FIRST, m));
    const m = list[Math.floor(random() * list.length)];
    return m ? { from: m.from, to: m.to } : null;
}

// 動かす手 { from, to }（なければ null）
export function chooseMove(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (!view.moves?.length) return null;
    // 1手で勝てるなら、やさしいも勝つ（最奥に届く手）
    const goalMove = view.moves.find(m => {
        const row = Math.floor(m.to / view.size);
        return row === 0 || row === view.size - 1;
    });
    if (goalMove) return { from: goalMove.from, to: goalMove.to };
    if (view.swapEnabled && view.ply === 0 && level !== 'easy' && unfairBoard(view)) {
        const opening = fairOpening(view, random);
        if (opening) return opening;
    }
    if (level === 'easy' && random() >= opt.sensible) {
        // 読まずに、動かせる手から無作為に選ぶ
        const m = view.moves[Math.floor(random() * view.moves.length)];
        return { from: m.from, to: m.to };
    }
    const { scored } = think(view, level);
    if (!scored.length) return { from: view.moves[0].from, to: view.moves[0].to };
    // 見落とし。勝ちが読めたときは、読みに任せる
    if (opt.slip && !scored.some(s => s.score > WIN / 2) && random() < opt.slip) {
        const safe = scored.filter(s => s.score > -WIN / 2);
        if (safe.length) {
            const { from, to } = safe[Math.floor(random() * safe.length)];
            return { from, to };
        }
    }
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ from, to, score }) => {
        const decided = Math.abs(score) > WIN / 2;
        const value = score + (decided ? 0 : random() * (opt.noise ?? 0));
        if (value > bestScore) {
            bestScore = value;
            best = { from, to };
        }
    });
    return best;
}

export function decide(view, level = 'normal') {
    if (shouldSwap(view, level)) return { type: 'swap' };
    const move = chooseMove(view, level);
    return move ? { type: 'move', from: move.from, to: move.to } : null;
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
    return fallback !== undefined && game.applyCommand(seat, { type: 'move', from: fallback.from, to: fallback.to });
}
