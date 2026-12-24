/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{
 *   free:  { beginner: { played, won, bestMs }, intermediate: { … }, expert: { … } }（難しさごと。ベストは最短のタイム）,
 *   daily: { 'YYYY-MM-DD:beginner': { ms } }（今日の問題。新しい日から DAILY_KEEP 日分）,
 *   variant: { 'torus:beginner': { played, won, bestMs }, … }（変わった盤の記録。今までの盤の free とは分ける。遊んだものだけ）
 * }
 * 最短のタイムは、ヒントも「元に戻す」も使わずに解いたときだけ比べる
 */

import { addDays } from './daily.js';
import { LEVEL_IDS, normalizeLevel } from './game.js';

export const DAILY_KEEP = 60;

const emptyRow = () => ({ played: 0, won: 0, bestMs: null });
export const emptyStats = () => ({ free: Object.fromEntries(LEVEL_IDS.map(level => [level, emptyRow()])), daily: {}, variant: {} });

// 難しさと盤の変え方（game.js の variantKey。今までの盤は ''）の記録
export const statsRow = (stats, level, variant = '') => (variant
    ? stats.variant[`${variant}:${normalizeLevel(level)}`] ?? emptyRow()
    : stats.free[normalizeLevel(level)]);

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
const best = (value) => (Number.isFinite(value) && value > 0 ? value : null);

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    const stats = emptyStats();
    if (!raw || typeof raw !== 'object') return stats;
    for (const level of LEVEL_IDS) {
        const row = raw.free?.[level];
        if (!row || typeof row !== 'object') continue;
        stats.free[level] = { played: count(row.played), won: count(row.won), bestMs: best(row.bestMs) };
    }
    for (const [key, row] of Object.entries(raw.variant ?? {})) {
        if (/^(torus|hex|multi|torus\+multi|hex\+multi|path|liar):(beginner|intermediate|expert)$/.test(key) && row) stats.variant[key] = { played: count(row.played), won: count(row.won), bestMs: best(row.bestMs) };
    }
    for (const [key, row] of Object.entries(raw.daily ?? {})) {
        if (/^\d{4}-\d{2}-\d{2}:(beginner|intermediate|expert)$/.test(key) && row && best(row.ms)) stats.daily[key] = { ms: row.ms };
    }
    return stats;
}

/**
 * 1ゲームが終わった（won：解いたか。地雷を踏んだら false）
 * assisted：ヒントか「元に戻す」を使った。返り値：{ bestMs }（最短のタイムを更新したか）
 */
export function recordGame(stats, level, { won, ms = 0, assisted = false, variant = '' }) {
    const row = statsRow(stats, level, variant);
    if (variant) stats.variant[`${variant}:${normalizeLevel(level)}`] = row;
    row.played++;
    const updated = { bestMs: false };
    if (!won) return updated;
    row.won++;
    if (assisted) return updated;
    if (row.bestMs === null || ms < row.bestMs) {
        row.bestMs = ms;
        updated.bestMs = true;
    }
    return updated;
}

// 今日の問題を解いた（同じ日・難しさは、早いほうを残す）
export function recordDaily(stats, key, level, { ms }) {
    const id = `${key}:${normalizeLevel(level)}`;
    if (!stats.daily[id] || ms < stats.daily[id].ms) stats.daily[id] = { ms };
    stats.daily = Object.fromEntries(Object.entries(stats.daily).sort().slice(-DAILY_KEEP * LEVEL_IDS.length));
}

// 今日の問題を続けて解いた日数（難しさはどれでもよい。today か、その前の日で終わる連続）
export function dailyStreak(stats, today) {
    const cleared = (key) => LEVEL_IDS.some(level => stats.daily[`${key}:${level}`]);
    let key = cleared(today) ? today : addDays(today, -1);
    let streak = 0;
    while (cleared(key)) {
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
