/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{
 *   free:  { 12|24|48|96: { played, won, bestMs } }（ピース数ごと。最短の時間は、ヒントを使わずに上がったときだけ）,
 *   turn:  free と同じ形（ピースが回転している遊び方の分）,
 *   daily: { 'YYYY-MM-DD': { ms } }（今日の問題。新しい日から DAILY_KEEP 日分）
 * }
 */

import { addDays, isDateKey } from './daily.js';
import { COUNTS } from './game.js';

export const DAILY_KEEP = 60;

const emptyRow = () => ({ played: 0, won: 0, bestMs: null });
const emptyRows = () => Object.fromEntries(COUNTS.map(n => [n, emptyRow()]));
export const emptyStats = () => ({ free: emptyRows(), turn: emptyRows(), daily: {} });

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
const best = (value) => (Number.isFinite(value) && value > 0 ? value : null);

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    const stats = emptyStats();
    if (!raw || typeof raw !== 'object') return stats;
    for (const kind of ['free', 'turn']) {
        for (const n of COUNTS) {
            const row = raw[kind]?.[n];
            if (row && typeof row === 'object') stats[kind][n] = { played: count(row.played), won: count(row.won), bestMs: best(row.bestMs) };
        }
    }
    for (const [key, day] of Object.entries(raw.daily ?? {})) {
        if (isDateKey(key) && day && best(day.ms)) stats.daily[key] = { ms: day.ms };
    }
    return stats;
}

/**
 * 1ゲームが終わった（won：上がったか。上がらずにやめたら false）
 * 返り値：{ bestMs }（最短の時間を更新したか）
 */
export function recordGame(stats, { count: n, won, ms = 0, hints = 0, rotate = false }) {
    const row = stats[rotate ? 'turn' : 'free'][n];
    row.played++;
    const updated = { bestMs: false };
    if (!won) return updated;
    row.won++;
    if (hints > 0) return updated;
    if (row.bestMs === null || ms < row.bestMs) {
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

// 時間の表示（'2:05'。1時間を超えたら '1:02:05'）
export function formatTime(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
