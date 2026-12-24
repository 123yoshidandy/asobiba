/**
 * 遊んだ記録（端末に保存する。DOM に触れない）。CPU の強さごとに { played, wins }
 */

const LEVELS = ['easy', 'normal', 'strong'];
const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
const entryOf = (raw) => ({ played: count(raw?.played), wins: count(raw?.wins) });

export const normalizeStats = (raw) => Object.fromEntries(LEVELS.map(level => [level, entryOf(raw?.[level])]));

export function recordGame(stats, level, { won }) {
    const entry = stats[level];
    entry.played++;
    if (won) entry.wins++;
    return { best: false };
}

export function bestText(stats, level) {
    const s = stats[level];
    return s.played ? `${s.wins} 勝（全 ${s.played} 戦）` : 'まだ記録がありません';
}
