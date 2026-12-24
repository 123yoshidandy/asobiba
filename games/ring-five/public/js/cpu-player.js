// packages/line-kit 0.1.0 からコピーしたファイル。ここでは直さず、packages/line-kit で直してから同期する
/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤と合法手。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。深さと局面の数で打ち切り、時間は使わない）
 * - やさしい：ほとんど合法手からの無作為。ただし、すぐ勝てる手は指す
 * - ふつう：浅い読みに小さな迷い。ときどき読みの点を使わず、すぐには負けない手から無作為に指す
 * - つよい：局面の上限まで深く読む
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, WIN } from './engine.js';
import { LEVELS } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS, LEVELS };
export const normalizeLevel = createNormalizeLevel();

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    const text = JSON.stringify(view.state);
    for (let i = 0; i < text.length; i++) seed = Math.imul(seed ^ text.charCodeAt(i), 0x165667B1);
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

const pick = (list, random) => list[Math.floor(random() * list.length)];

export function decide(view, level = 'normal') {
    level = normalizeLevel(level);
    if (!view.step || !view.legal.length) return null;
    const opt = LEVELS[level];
    const random = cpuRandom(view);
    if (level === 'easy') {
        const win = analyze(view.state, { depth: 1 }).scored.find(x => x.score > WIN / 2);
        return win ? win.command : pick(view.legal, random);
    }
    const { scored } = analyze(view.state, opt);
    if (!scored.length) return null;
    if (opt.slip && !scored.some(s => s.score > WIN / 2) && random() < opt.slip) {
        const safe = scored.filter(s => s.score > -WIN / 2);
        if (safe.length) return pick(safe, random).command;
    }
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ command, score }) => {
        const value = score + (Math.abs(score) > WIN / 2 ? 0 : random() * opt.noise);
        if (value > bestScore) {
            bestScore = value;
            best = command;
        }
    });
    return best;
}

// 人の席のおすすめの手（ヒント）。CPU（つよい）と同じ読み。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || game.current !== seat) return null;
    return decide(createGameView(game, seat), 'strong');
}

// CPU の番なら1操作打つ。打てたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    if (command && game.applyCommand(seat, command)) return true;
    return view.legal.length > 0 && game.applyCommand(seat, view.legal[0]);
}
