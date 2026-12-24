/**
 * 遊んだ記録（端末に保存する。DOM に触れない）。難しさごとに { played, clears, best }
 */

import { LEVELS } from './game.js';

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
const entryOf = (raw) => ({ played: count(raw?.played), clears: count(raw?.clears), best: count(raw?.best) });

export const normalizeStats = (raw) => Object.fromEntries(LEVELS.map(level => [level, entryOf(raw?.[level])]));

// 終わった回を記録する。戻り値：{ best }（最高得点を更新した）
export function recordGame(stats, state) {
    const entry = stats[state.level];
    entry.played++;
    if (state.phase === 'clear') entry.clears++;
    const best = state.score > entry.best;
    if (best) entry.best = state.score;
    return { best };
}

export const formatScore = (score) => Math.floor(score).toLocaleString('en-US');

export function bestText(stats, level) {
    const s = stats[level];
    return s.played ? `最高 ${formatScore(s.best)} 点・全面突破 ${s.clears} 回` : 'まだ記録がありません';
}
