/**
 * 遊んだ記録（端末に保存する。DOM に触れない）。難しさと面ごとに { played, stars, best }
 */

import { LEVELS, STAGES } from './game.js';

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
const entryOf = (raw) => ({ played: count(raw?.played), stars: Math.min(3, count(raw?.stars)), best: count(raw?.best) });

export const normalizeStats = (raw) => Object.fromEntries(LEVELS.map(level => [level, STAGES.map((_, i) => entryOf(raw?.[level]?.[i]))]));

// 終わった回を記録する。戻り値：{ best }（最高得点を更新した）
export function recordGame(stats, level, stage, { score, stars }) {
    const entry = stats[level][stage];
    entry.played++;
    entry.stars = Math.max(entry.stars, count(stars));
    const best = count(score) > entry.best;
    if (best) entry.best = count(score);
    return { best };
}

// 遊べる最後の面。どれかの難しさでクリアした面の次まで
export function unlocked(stats) {
    let top = 0;
    for (const level of LEVELS) stats[level].forEach((entry, i) => { if (entry.stars > 0) top = Math.max(top, i + 1); });
    return Math.min(top, STAGES.length - 1);
}

export function bestText(stats, level, stage) {
    const s = stats[level][stage];
    return s.played ? `この面の最高 ${s.best} 点・星 ${s.stars} つ` : 'この面の記録はまだありません';
}
