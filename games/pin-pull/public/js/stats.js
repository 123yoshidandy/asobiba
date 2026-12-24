/**
 * クリアした面の記録（端末に保存する。DOM に触れない）。難しさごとに { played, wins, cleared: [面の番号] }
 */

const LEVELS = ['easy', 'normal', 'strong'];
const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
const entryOf = (raw) => ({ played: count(raw?.played), wins: count(raw?.wins), cleared: Array.isArray(raw?.cleared) ? raw.cleared.filter((n) => Number.isInteger(n) && n >= 0) : [] });

export const normalizeStats = (raw) => Object.fromEntries(LEVELS.map((level) => [level, entryOf(raw?.[level])]));

// 終わった回を記録する。戻り値：{ best }（初めてクリアした面）
export function recordGame(stats, level, { won, stage }) {
    const entry = stats[level];
    entry.played++;
    if (!won) return { best: false };
    entry.wins++;
    const best = !entry.cleared.includes(stage);
    if (best) entry.cleared.push(stage);
    return { best };
}

export function bestText(stats, level) {
    const s = stats[level];
    return s.played ? `クリアした面 ${s.cleared.length}（挑戦 ${s.played} 回）` : 'まだ記録がありません';
}
