/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 * 遊び方（相手・難しさ・パネル数・順番）ごとに { played, wins, best }
 */

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
const entryOf = (raw) => ({ played: count(raw?.played), wins: count(raw?.wins), best: count(raw?.best) });

export const keyOf = ({ vs, level, panels, reverse }) => `${vs ? 'vs' : 'solo'}-${level}-${panels}-${reverse ? 'back' : 'front'}`;

export const normalizeStats = (raw) => Object.fromEntries(Object.entries(raw ?? {}).map(([key, value]) => [key, entryOf(value)]));

// 終わった回を記録する。戻り値：{ best }（覚えた長さを更新した）
export function recordGame(stats, key, { score, won }) {
    const entry = stats[key] ??= entryOf(null);
    entry.played++;
    if (won) entry.wins++;
    const best = count(score) > entry.best;
    if (best) entry.best = count(score);
    return { best };
}

export function bestText(stats, options) {
    const s = stats[keyOf(options)];
    if (!s) return 'まだ記録がありません';
    return options.vs ? `${s.wins} 勝・最長 ${s.best}（全 ${s.played} 回）` : `最長 ${s.best}・クリア ${s.wins} 回（全 ${s.played} 回）`;
}
