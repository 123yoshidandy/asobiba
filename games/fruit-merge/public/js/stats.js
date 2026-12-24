/**
 * 遊んだ記録（端末に保存する。DOM に触れない）：{ played, bestScore, bestFruit }
 */

import { FRUITS } from './game.js';

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);

export const normalizeStats = (raw) => ({
    played: count(raw?.played),
    bestScore: count(raw?.bestScore),
    bestFruit: Math.min(FRUITS.length - 1, count(raw?.bestFruit))
});

export const emptyStats = () => normalizeStats(null);

export function recordGame(stats, game) {
    stats.played++;
    stats.bestFruit = Math.max(stats.bestFruit, game.best);
    const best = game.score > stats.bestScore;
    if (best) stats.bestScore = game.score;
    return { best };
}

export const formatScore = (score) => Math.floor(score).toLocaleString('en-US');

export const bestText = (stats) => (stats.played ? `最高 ${formatScore(stats.bestScore)} 点・いちばん大きいのは${FRUITS[stats.bestFruit].name}` : 'まだ記録がありません');
