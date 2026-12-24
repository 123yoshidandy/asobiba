/**
 * CPU の仲間とヒント。使うのは、自分のいちばん小さい札と、場の札だけ（ほかの人の札は見ない）
 * CPU は「場の札との差」に比例した時間を待って出す。強さは、数え方のぶれの大きさ
 * 待つ時間の乱れは、シードと局面から作る（進行の乱数は使わない）
 */

import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const normalizeLevel = createNormalizeLevel();
export const CPU_OPTIONS = [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }];

export const BASE_MS = 900;     // どの札でも、この時間は待つ
export const STEP_MS = 220;     // 差1につき待つ時間
export const PROFILES = {
    easy: { jitter: 0.35 },
    normal: { jitter: 0.12 },
    strong: { jitter: 0.02 }
};

const gapOf = (game, seat) => game.hands[seat][0] - (game.pile.at(-1) ?? 0) - 1;

// その席が、直前の札（か段の始まり）から何ミリ秒後に出すか
export function waitMs(game, seat, profile = PROFILES.normal) {
    const card = game.hands[seat][0];
    const random = createRandom((game.options.seed ^ Math.imul(game.level * 1000 + card, 2654435761) ^ game.pile.length) >>> 0);
    return Math.round(BASE_MS + gapOf(game, seat) * STEP_MS * (1 + profile.jitter * (random() * 2 - 1)));
}

// 出し合いの最中に、次に出す CPU（いちばん待ちが短い席）
export function cpuNext(game, profile = PROFILES.normal) {
    if (game.phase !== 'play') return null;
    return game.players.filter(p => p.isCPU && game.hands[p.id].length)
        .map(p => ({ seat: p.id, wait: waitMs(game, p.id, profile) }))
        .sort((a, b) => a.wait - b.wait)[0] ?? null;
}

// 次に動かす CPU の席（準備はすぐ。出し合いは、待ちが短い順）
export function cpuActors(game, profile = PROFILES.normal) {
    if (game.phase === 'ready') return game.actors().filter(seat => game.players[seat].isCPU);
    const next = cpuNext(game, profile);
    return next ? [next.seat] : [];
}

export function runCpuStep(game, seat) {
    if (seat === undefined || !game.actors().includes(seat)) return false;
    return game.applyCommand(seat, game.phase === 'ready' ? { type: 'ready' } : { type: 'play', card: game.hands[seat][0] });
}

// ヒント：準備か、自分のいちばん小さい札と、待つ時間の目安
export function suggest(game, seat) {
    if (!game.actors().includes(seat)) return null;
    if (game.phase === 'ready') return { type: 'ready' };
    return { type: 'play', card: game.hands[seat][0], gap: gapOf(game, seat), wait: BASE_MS + gapOf(game, seat) * STEP_MS };
}
