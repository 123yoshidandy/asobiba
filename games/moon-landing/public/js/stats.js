/**
 * 遊んだ記録（端末に保存する。DOM に触れない）。難しさごとに { played, wins, fuel: { 面: 残った燃料の最高（%） } }
 */

const LEVELS = ['easy', 'normal', 'strong'];
const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
const entryOf = (raw) => ({
    played: count(raw?.played), wins: count(raw?.wins),
    fuel: Object.fromEntries(Object.entries(raw?.fuel ?? {}).map(([k, v]) => [k, count(v)]))
});

export const normalizeStats = (raw) => Object.fromEntries(LEVELS.map(level => [level, entryOf(raw?.[level])]));

export function recordGame(stats, level, { stage, score, won }) {
    const entry = stats[level];
    entry.played++;
    if (!won) return { best: false };
    entry.wins++;
    const best = entry.fuel[stage] === undefined || score > entry.fuel[stage];
    if (best) entry.fuel[stage] = score;
    return { best };
}

// 遊べる面の数：どれかの難しさで降りた面の次まで
export function unlocked(stats, total) {
    const cleared = LEVELS.flatMap(level => Object.keys(stats[level].fuel).map(Number));
    return Math.min(total, Math.max(-1, ...cleared) + 2);
}

export function bestText(stats, level, stage = 0) {
    const best = stats[level].fuel[stage];
    return best === undefined ? 'この面の記録はまだありません' : `この面の最高：燃料 ${best}% を残して着陸`;
}
