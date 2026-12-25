/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{
 *   free:  { played, won, bestMoves, bestMs }（記録は手数とタイム）,
 *   variants: { 'suit-4': free と同じ形, ... }（遊び方を変えた対局。遊んだものだけ）,
 *   daily: { 'YYYY-MM-DD': { moves, ms } }（今日の問題。新しい日から DAILY_KEEP 日分）
 * }
 * 最少の手数と最短のタイムは、ヒントを使わずに上がったときだけ比べる
 */

import { addDays, isDateKey } from './daily.js';
import { DEFAULT_VARIANT } from './game.js';

export const DAILY_KEEP = 60;

export const emptyStats = () => ({ free: { played: 0, won: 0, bestMoves: null, bestMs: null }, daily: {} });

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
const best = (value) => (Number.isFinite(value) && value > 0 ? value : null);

// 遊び方の記録の行（今までの決まりは free）
export const rowOf = (stats, variant = DEFAULT_VARIANT) => (variant === DEFAULT_VARIANT ? stats.free : stats.variants?.[variant] ?? emptyStats().free);

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    const stats = emptyStats();
    if (!raw || typeof raw !== 'object') return stats;
    const read = (row) => ({ played: count(row.played), won: count(row.won), bestMoves: best(row.bestMoves), bestMs: best(row.bestMs) });
    if (raw.free && typeof raw.free === 'object') stats.free = read(raw.free);
    for (const [id, row] of Object.entries(raw.variants ?? {})) {
        if (/^(color-[23]|suit-[234]|eightoff)$/.test(id) && row && typeof row === 'object') (stats.variants ??= {})[id] = read(row);
    }
    for (const [key, day] of Object.entries(raw.daily ?? {})) {
        if (isDateKey(key) && day && best(day.ms) && best(day.moves)) stats.daily[key] = { moves: day.moves, ms: day.ms };
    }
    return stats;
}

/**
 * 1ゲームが終わった（won：上がったか。上がらずにやめたら false）
 * 返り値：{ bestMoves, bestMs }（最少の手数・最短のタイムを更新したか）
 */
export function recordGame(stats, { won, moves = 0, ms = 0, hints = 0, variant = DEFAULT_VARIANT }) {
    const row = variant === DEFAULT_VARIANT ? stats.free : ((stats.variants ??= {})[variant] ??= emptyStats().free);
    row.played++;
    const updated = { bestMoves: false, bestMs: false };
    if (!won) return updated;
    row.won++;
    if (hints > 0) return updated;
    if (row.bestMoves === null || moves < row.bestMoves) {
        row.bestMoves = moves;
        updated.bestMoves = true;
    }
    if (row.bestMs === null || ms < row.bestMs) {
        row.bestMs = ms;
        updated.bestMs = true;
    }
    return updated;
}

// 今日の問題を上がった
export function recordDaily(stats, key, { moves, ms }) {
    stats.daily[key] = { moves, ms };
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
