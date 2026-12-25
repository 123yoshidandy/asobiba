/**
 * 遊んだ記録（端末に保存する。DOM に触れない）。難しさごとに { played, wins, best }
 */

const LEVELS = ['easy', 'normal', 'strong'];
const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
const entryOf = (raw) => ({ played: count(raw?.played), wins: count(raw?.wins), best: count(raw?.best) });

// ダブルスの記録は、シングルスと分けて持つ
const KEYS = [...LEVELS, ...LEVELS.map(level => `doubles-${level}`)];
export const normalizeStats = (raw) => Object.fromEntries(KEYS.map(level => [level, entryOf(raw?.[level])]));

// 終わった回を記録する。outcome：{ score, won }。戻り値：{ best }（最高得点を更新した）
export function recordGame(stats, level, { score, won }) {
    const entry = stats[level];
    entry.played++;
    if (won) entry.wins++;
    const best = count(score) > entry.best;
    if (best) entry.best = count(score);
    return { best };
}

export function bestText(stats, level) {
    const s = stats[level];
    return s.played ? `勝ち ${s.wins} 回（全 ${s.played} 回）` : 'まだ記録がありません';
}
