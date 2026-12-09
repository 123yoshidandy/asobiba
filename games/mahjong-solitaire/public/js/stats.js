/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{
 *   free:  { turtle|pyramid|small: { played, won, bestMs, bestHints } }（盤の形ごと。記録は時間とヒントの回数）,
 *   daily: { 'YYYY-MM-DD': { ms, hints } }（今日の問題。新しい日から DAILY_KEEP 日分）
 * }
 * 最短の時間は、ヒントを使わずに上がったときだけ比べる。ヒントの最少の回数は、上がったときに比べる
 */

import { addDays, isDateKey } from './daily.js';
import { LAYOUT_IDS } from './game.js';

export const DAILY_KEEP = 60;

const emptyRow = () => ({ played: 0, won: 0, bestMs: null, bestHints: null });
export const emptyStats = () => ({ free: Object.fromEntries(LAYOUT_IDS.map(id => [id, emptyRow()])), daily: {} });

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
const best = (value) => (Number.isFinite(value) && value > 0 ? value : null);
const bestCount = (value) => (Number.isInteger(value) && value >= 0 ? value : null);

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    const stats = emptyStats();
    if (!raw || typeof raw !== 'object') return stats;
    for (const id of LAYOUT_IDS) {
        const row = raw.free?.[id];
        if (row && typeof row === 'object') stats.free[id] = { played: count(row.played), won: count(row.won), bestMs: best(row.bestMs), bestHints: bestCount(row.bestHints) };
    }
    for (const [key, day] of Object.entries(raw.daily ?? {})) {
        if (isDateKey(key) && day && best(day.ms) && bestCount(day.hints) !== null) stats.daily[key] = { ms: day.ms, hints: day.hints };
    }
    return stats;
}

/**
 * 1ゲームが終わった（won：上がったか。上がらずにやめたら false）
 * 返り値：{ bestMs, bestHints }（最短の時間・ヒントの最少の回数を更新したか）
 */
export function recordGame(stats, { layout, won, ms = 0, hints = 0 }) {
    const row = stats.free[layout];
    row.played++;
    const updated = { bestMs: false, bestHints: false };
    if (!won) return updated;
    row.won++;
    if (row.bestHints === null || hints < row.bestHints) {
        row.bestHints = hints;
        updated.bestHints = true;
    }
    if (hints > 0) return updated;
    if (row.bestMs === null || ms < row.bestMs) {
        row.bestMs = ms;
        updated.bestMs = true;
    }
    return updated;
}

// 今日の問題を上がった
export function recordDaily(stats, key, { ms, hints }) {
    stats.daily[key] = { ms, hints };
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
