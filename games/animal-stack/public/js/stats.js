/**
 * 遊んだ記録（DOM に触れない）
 * { played, bestCount, bestHeight（世界の長さ）, versus: { easy: { win, lose }, normal, strong } }
 */

import { CPU_LEVELS } from './cpu-levels.js';

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);

export const emptyStats = () => ({
    played: 0, bestCount: 0, bestHeight: 0,
    versus: Object.fromEntries(CPU_LEVELS.map(level => [level, { win: 0, lose: 0 }]))
});

export function normalizeStats(raw) {
    const base = emptyStats();
    if (!raw || typeof raw !== 'object') return base;
    base.played = count(raw.played);
    base.bestCount = count(raw.bestCount);
    base.bestHeight = count(raw.bestHeight);
    for (const level of CPU_LEVELS) {
        base.versus[level] = { win: count(raw.versus?.[level]?.win), lose: count(raw.versus?.[level]?.lose) };
    }
    return base;
}

/**
 * 1回が終わった。高さと数の記録は、ひとりで遊んだときだけ。CPU 戦は、人が先手（0）
 * 返り値：{ best }（ひとりの記録を更新したか）
 */
export function recordGame(stats, game) {
    stats.played++;
    let best = false;
    if (game.mode === 'solo') {
        const stacked = game.bodies.length - (game.over ? 1 : 0);
        const height = Math.floor(game.height);
        best = stacked > stats.bestCount || height > stats.bestHeight;
        stats.bestCount = Math.max(stats.bestCount, stacked);
        stats.bestHeight = Math.max(stats.bestHeight, height);
    } else if (game.mode === 'cpu' && game.over) {
        const level = stats.versus[game.level];
        if (level) level[game.over.loser === 1 ? 'win' : 'lose']++;
    }
    return { best };
}
