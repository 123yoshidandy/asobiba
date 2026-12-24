/**
 * 遊んだ記録（端末に保存する。DOM に触れない）：{ played, best: { easy, normal, hard } }
 */

import { DIFFICULTIES } from './game.js';

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);

export const normalizeStats = (raw) => ({
    played: count(raw?.played),
    best: Object.fromEntries(DIFFICULTIES.map(d => [d.id, count(raw?.best?.[d.id])]))
});

export function recordGame(stats, game) {
    stats.played++;
    const best = game.score > stats.best[game.difficulty];
    if (best) stats.best[game.difficulty] = game.score;
    return { best };
}

export const formatScore = (score) => Math.floor(score).toLocaleString('en-US');

export const bestText = (stats, difficulty) => (stats.best[difficulty] ? `最高 ${formatScore(stats.best[difficulty])} 点` : 'まだ記録がありません');
