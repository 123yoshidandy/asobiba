/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{
 *   free:  { played, won, bestMs, bestLeft }（ふつうのゲーム。bestLeft は、終わったときの残りの札の最少枚数。上がれば 0）,
 *   daily: { 'YYYY-MM-DD': { ms } }（今日の問題。新しい日から DAILY_KEEP 日分）
 * }
 * 最短のタイムと残りの最少枚数は、ヒントを使わなかったゲームだけで比べる
 */

import { addDays } from './daily.js';

export const DAILY_KEEP = 60;

export const emptyStats = () => ({ free: { played: 0, won: 0, bestMs: null, bestLeft: null }, daily: {} });

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
const best = (value) => (Number.isFinite(value) && value > 0 ? value : null);

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    const stats = emptyStats();
    if (!raw || typeof raw !== 'object') return stats;
    const row = raw.free;
    if (row && typeof row === 'object') {
        stats.free = { played: count(row.played), won: count(row.won), bestMs: best(row.bestMs), bestLeft: Number.isInteger(row.bestLeft) && row.bestLeft >= 0 ? row.bestLeft : null };
    }
    for (const [key, entry] of Object.entries(raw.daily ?? {})) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(key) && entry && best(entry.ms)) stats.daily[key] = { ms: entry.ms };
    }
    return stats;
}

/**
 * 1ゲームが終わった（won：上がったか。上がらずにやめたら false。left：そのときの残りの札の枚数）
 * 返り値：{ bestMs, bestLeft }（最短のタイム・残りの最少枚数を更新したか）
 */
export function recordGame(stats, { won, left = 0, ms = 0, hints = 0 }) {
    const row = stats.free;
    row.played++;
    const updated = { bestMs: false, bestLeft: false };
    if (won) row.won++;
    if (hints > 0) return updated;
    const remain = won ? 0 : left;
    if (row.bestLeft === null || remain < row.bestLeft) {
        row.bestLeft = remain;
        updated.bestLeft = true;
    }
    if (won && (row.bestMs === null || ms < row.bestMs)) {
        row.bestMs = ms;
        updated.bestMs = true;
    }
    return updated;
}

// 今日の問題を上がった
export function recordDaily(stats, key, { ms }) {
    stats.daily[key] = { ms };
    stats.daily = Object.fromEntries(Object.entries(stats.daily).sort().slice(-DAILY_KEEP));
}

// 今日の問題を続けて上がった日数（today か、その前の日で終わる連続）
export function dailyStreak(stats, today) {
    let key = stats.daily[today] ? today : addDays(today, -1);
    let streak = 0;
    while (stats.daily[key]) {
        streak++;
        key = addDays(key, -1);
    }
    return streak;
}

// タイムの表示（'2:05'。1時間を超えたら '1:02:05'）
export function formatTime(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
