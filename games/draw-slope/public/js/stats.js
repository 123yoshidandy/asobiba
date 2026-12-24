/**
 * 解いた記録（端末に保存する。DOM に触れない）。面ごとに { stars, best }（best：いちばん短かった線の長さ）
 */

import { LEVELS, countOf } from './game.js';

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);

export const normalizeStats = (raw) => Object.fromEntries(LEVELS.map(level => [level,
    Array.from({ length: countOf(level) }, (_, i) => ({ stars: Math.min(3, count(raw?.[level]?.[i]?.stars)), best: count(raw?.[level]?.[i]?.best) }))]));

export function recordGame(stats, level, stage, { stars, length }) {
    const entry = stats[level][stage];
    const best = !entry.best || length < entry.best;
    if (best) entry.best = length;
    entry.stars = Math.max(entry.stars, stars);
    return { best };
}

export function bestText(stats, level, stage) {
    const s = stats[level][stage];
    const total = stats[level].reduce((sum, e) => sum + e.stars, 0);
    const own = s.stars ? `この面の最短 ${s.best}（星${s.stars}）` : 'この面はまだ解いていません';
    return `${own}・星の合計 ${total} / ${stats[level].length * 3}`;
}
