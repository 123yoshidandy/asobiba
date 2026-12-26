/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *   survive（やられるまで）：CPU の強さごとに { played, pct, kills }（広さの最大％と、倒した数の最高）
 *   timed（3分勝負）：CPU の強さごとに { played, wins, pct }
 */

const LEVELS = ['easy', 'normal', 'strong'];
const count = (value) => (Number.isFinite(value) && value >= 0 ? value : 0);
const entryOf = (raw) => ({ played: count(raw?.played), wins: count(raw?.wins), pct: count(raw?.pct), kills: count(raw?.kills) });
const tableOf = (raw) => Object.fromEntries(LEVELS.map(level => [level, entryOf(raw?.[level])]));

export const normalizeStats = (raw) => ({ survive: tableOf(raw?.survive), timed: tableOf(raw?.timed) });

export function recordGame(stats, level, { mode, won, pct, kills }) {
    const entry = stats[mode === 'timed' ? 'timed' : 'survive'][level];
    const best = entry.played > 0 && pct > entry.pct;
    entry.played++;
    if (won) entry.wins++;
    entry.pct = Math.max(entry.pct, pct);
    entry.kills = Math.max(entry.kills, kills);
    return { best };
}

export function bestText(stats, level, mode = 'survive') {
    const s = stats[mode === 'timed' ? 'timed' : 'survive'][level];
    if (!s.played) return 'まだ記録がありません';
    return mode === 'timed'
        ? `${s.wins} 勝（全 ${s.played} 戦）・最大 ${s.pct.toFixed(1)}%`
        : `最大 ${s.pct.toFixed(1)}%・倒した数 ${s.kills}（全 ${s.played} 回）`;
}
