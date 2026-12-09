/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{
 *   free:  { small|medium|large: { played, won, bestMs, bestShuffles } }（盤の大きさごと。記録は時間と並べ替えの回数）,
 *   daily: { 'YYYY-MM-DD': { ms, shuffles } }（今日の問題。新しい日から DAILY_KEEP 日分）
 * }
 * 最短の時間と、並べ替えの最少の回数は、ヒントを使わずに上がったときだけ比べる
 */

import { addDays, isDateKey } from './daily.js';
import { SIZE_IDS } from './game.js';

export const DAILY_KEEP = 60;

const emptyRow = () => ({ played: 0, won: 0, bestMs: null, bestShuffles: null });
export const emptyStats = () => ({ free: Object.fromEntries(SIZE_IDS.map(id => [id, emptyRow()])), daily: {} });

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
const best = (value) => (Number.isFinite(value) && value > 0 ? value : null);
const bestCount = (value) => (Number.isInteger(value) && value >= 0 ? value : null);

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    const stats = emptyStats();
    if (!raw || typeof raw !== 'object') return stats;
    for (const id of SIZE_IDS) {
        const row = raw.free?.[id];
        if (row && typeof row === 'object') stats.free[id] = { played: count(row.played), won: count(row.won), bestMs: best(row.bestMs), bestShuffles: bestCount(row.bestShuffles) };
    }
    for (const [key, day] of Object.entries(raw.daily ?? {})) {
        if (isDateKey(key) && day && best(day.ms) && bestCount(day.shuffles) !== null) stats.daily[key] = { ms: day.ms, shuffles: day.shuffles };
    }
    return stats;
}

/**
 * 1ゲームが終わった（won：上がったか。上がらずにやめたら false）
 * 返り値：{ bestMs, bestShuffles }（最短の時間・並べ替えの最少の回数を更新したか）
 */
export function recordGame(stats, { size, won, ms = 0, shuffles = 0, hints = 0 }) {
    const row = stats.free[size];
    row.played++;
    const updated = { bestMs: false, bestShuffles: false };
    if (!won) return updated;
    row.won++;
    if (hints > 0) return updated;
    if (row.bestMs === null || ms < row.bestMs) {
        row.bestMs = ms;
        updated.bestMs = true;
    }
    if (row.bestShuffles === null || shuffles < row.bestShuffles) {
        row.bestShuffles = shuffles;
        updated.bestShuffles = true;
    }
    return updated;
}

// 今日の問題を上がった
export function recordDaily(stats, key, { ms, shuffles }) {
    stats.daily[key] = { ms, shuffles };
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

// 時間の表示（'2:05'。1時間を超えたら '1:02:05'）
export function formatTime(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
