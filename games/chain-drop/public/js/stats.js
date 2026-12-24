/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *   solo：{ played, bestScore, bestChain }
 *   cpu ：強さごとに { played, wins, bestChain }
 */

import { CPU_LEVELS } from './cpu-levels.js';

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
const soloOf = (raw) => ({ played: count(raw?.played), bestScore: count(raw?.bestScore), bestChain: count(raw?.bestChain) });
const cpuOf = (raw) => ({ played: count(raw?.played), wins: count(raw?.wins), bestChain: count(raw?.bestChain) });

export const normalizeStats = (raw) => ({
    solo: soloOf(raw?.solo),
    cpu: Object.fromEntries(CPU_LEVELS.map(level => [level, cpuOf(raw?.cpu?.[level])]))
});

export const emptyStats = () => normalizeStats(null);

// 終わったゲームを記録する。戻り値：{ best }（1人用の最高得点を更新した）
export function recordGame(stats, match) {
    const me = match.players[0];
    const entry = match.mode === 'solo' ? stats.solo : stats.cpu[match.cpu];
    if (!entry) return { best: false };
    entry.played++;
    entry.bestChain = Math.max(entry.bestChain, me.maxChain);
    let best = false;
    if (match.mode === 'solo') {
        if (me.score > entry.bestScore) { entry.bestScore = me.score; best = true; }
    } else if (match.winner === 0) {
        entry.wins++;
    }
    return { best };
}

export const formatScore = (score) => Math.floor(score).toLocaleString('en-US');

export function bestText(stats, mode, level) {
    if (mode === 'solo') {
        const s = stats.solo;
        return s.played ? `最高 ${formatScore(s.bestScore)} 点・${s.bestChain} 連鎖` : 'まだ記録がありません';
    }
    const s = stats.cpu[level];
    return s?.played ? `${s.played} 戦 ${s.wins} 勝・最大 ${s.bestChain} 連鎖` : 'まだ記録がありません';
}
