/**
 * 遊んだ記録（DOM に触れない）。{ played, cleared: [消した面の番号…], endlessBest, endlessShots, levelBest: { 面: 点 } }
 */

import { LEVEL_COUNT } from './levels.js';

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);

export const emptyStats = () => ({ played: 0, cleared: [], endlessBest: 0, levelBest: {} });

export function normalizeStats(raw) {
    const base = emptyStats();
    if (!raw || typeof raw !== 'object') return base;
    base.played = count(raw.played);
    base.endlessBest = count(raw.endlessBest);
    if (Array.isArray(raw.cleared)) base.cleared = [...new Set(raw.cleared)].filter(n => Number.isInteger(n) && n >= 1 && n <= LEVEL_COUNT).sort((a, b) => a - b);
    for (const [level, score] of Object.entries(raw.levelBest ?? {})) {
        const n = Number(level);
        if (Number.isInteger(n) && n >= 1 && n <= LEVEL_COUNT) base.levelBest[n] = count(score);
    }
    return base;
}

// 選べる面の数（消した面の次まで）
export const unlockedLevels = (stats) => Math.min(LEVEL_COUNT, (stats.cleared.length ? stats.cleared[stats.cleared.length - 1] : 0) + 1);

// 1回が終わった。返り値：{ best }（最高記録を更新したか）
export function recordGame(stats, game) {
    stats.played++;
    let best = false;
    if (game.mode === 'endless') {
        best = game.score > stats.endlessBest;
        if (best) stats.endlessBest = game.score;
    } else if (game.over === 'win') {
        if (!stats.cleared.includes(game.level)) stats.cleared = [...stats.cleared, game.level].sort((a, b) => a - b);
        best = game.score > (stats.levelBest[game.level] ?? 0);
        if (best) stats.levelBest[game.level] = game.score;
    }
    return { best };
}

export const formatScore = (score) => Math.floor(score).toLocaleString('en-US');
