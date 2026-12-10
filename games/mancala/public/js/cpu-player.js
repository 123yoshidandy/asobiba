/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。深さと局面の数で打ち切り、時間は使わない）
 * - やさしい：ほとんど選べる穴からの無作為（読まない）。1割強だけ、1手読み（ストアが一番増える手）で指す
 * - ふつう：4手読み。同じ点の手は無作為に選び、点が近い手は少し迷う
 * - つよい：6手から、局面の上限まで深く（14手まで）。迷わない
 * 旧い保存の強さ（expert・hard）は normalizeLevel で つよい に読み替える
 * 局面の上限は、スマホで1手1秒ほどに収まるように決めた（README に測った値を書く）
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, WIN } from './engine.js';

export const CPU_LEVELS = ['easy', 'normal', 'strong'];
export const LEVELS = {
    easy: { depth: 1 },
    normal: { depth: 4, noise: 0.8 },
    strong: { depth: 6, maxDepth: 14, nodeLimit: 120000, noise: 0 }
};
// やさしいが、無作為ではなく読んで指す割合
const EASY_SENSIBLE = 0.12;
// 旧い強さの id（保存した設定・遊びかけの対局・部屋の保存）を今の3段階に読み替える。知らない id は ふつう
const LEGACY_LEVELS = { expert: 'strong', hard: 'strong', master: 'strong' };
export const normalizeLevel = (id) => (CPU_LEVELS.includes(id) ? id : (Object.hasOwn(LEGACY_LEVELS, id) ? LEGACY_LEVELS[id] : 'normal'));

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((n, i) => { seed = Math.imul(seed ^ (n * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

export function think(view, level = 'normal') {
    const opt = LEVELS[normalizeLevel(level)];
    return analyze(view.board, view.current, opt);
}

export function chooseMove(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (!view.moves?.length) return null;
    if (level === 'easy' && random() >= EASY_SENSIBLE) {
        // 読まずに、選べる穴から無作為に選ぶ
        return view.moves[Math.floor(random() * view.moves.length)];
    }
    const { scored } = think(view, level);
    if (!scored.length) return null;
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ pit, score }) => {
        const decided = Math.abs(score) > WIN / 2;
        const value = score + (decided ? 0 : random() * (opt.noise ?? 0));
        if (value > bestScore) {
            bestScore = value;
            best = pit;
        }
    });
    return best;
}

export function decide(view, level = 'normal') {
    const pit = chooseMove(view, level);
    return pit === null ? null : { type: 'move', pit };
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
    return fallback !== undefined && game.applyCommand(seat, { type: 'move', pit: fallback });
}
