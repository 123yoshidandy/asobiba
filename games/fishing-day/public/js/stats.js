/**
 * 遊んだ記録と図鑑（端末に保存する。DOM に触れない）
 * 難しさごとに { played, wins, best }、図鑑は魚の id ごとに { count, max }
 */

import { LEVELS } from './game.js';
import { FISH } from './fish.js';

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
const entryOf = (raw) => ({ played: count(raw?.played), wins: count(raw?.wins), best: count(raw?.best) });

export function normalizeStats(raw) {
    const book = {};
    for (const fish of FISH) {
        const one = raw?.book?.[fish.id];
        if (count(one?.count)) book[fish.id] = { count: count(one.count), max: Number(one.max) || 0 };
    }
    return { ...Object.fromEntries(LEVELS.map(level => [level, entryOf(raw?.[level])])), book };
}

// 図鑑に1匹足す。戻り値：はじめて釣った魚か
export function recordCatch(stats, { id, size }) {
    const one = stats.book[id];
    stats.book[id] = { count: (one?.count ?? 0) + 1, max: Math.max(one?.max ?? 0, size) };
    return !one;
}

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
    const kinds = `図鑑 ${Object.keys(stats.book).length}/${FISH.length}`;
    return s.played ? `最高 ${s.best} 点・目標達成 ${s.wins} 回・${kinds}` : `まだ記録がありません・${kinds}`;
}
