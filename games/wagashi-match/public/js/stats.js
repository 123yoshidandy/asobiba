/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{
 *   moves: { played, cleared, best },      手数制限：回数・目標を超えた回数・最高点
 *   time:  { played, best },               時間制限：回数・最高点
 *   relax: { played, bestChain },          ゆっくり：回数・最大の連鎖
 *   daily: { 'YYYY-MM-DD': { score, cleared } }（今日の問題。新しい日から DAILY_KEEP 日分）
 * }
 * 最高点は、ヒントを使わずに終わったときだけ比べる
 */

import { addDays, isDateKey } from './daily.js';

export const DAILY_KEEP = 60;

export const emptyStats = () => ({
    moves: { played: 0, cleared: 0, best: null },
    time: { played: 0, best: null },
    relax: { played: 0, bestChain: 0 },
    daily: {}
});

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
const best = (value) => (Number.isFinite(value) && value > 0 ? value : null);

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    const stats = emptyStats();
    if (!raw || typeof raw !== 'object') return stats;
    const { moves, time, relax } = raw;
    if (moves && typeof moves === 'object') stats.moves = { played: count(moves.played), cleared: count(moves.cleared), best: best(moves.best) };
    if (time && typeof time === 'object') stats.time = { played: count(time.played), best: best(time.best) };
    if (relax && typeof relax === 'object') stats.relax = { played: count(relax.played), bestChain: count(relax.bestChain) };
    for (const [key, day] of Object.entries(raw.daily ?? {})) {
        if (isDateKey(key) && day && Number.isFinite(day.score) && typeof day.cleared === 'boolean') stats.daily[key] = { score: day.score, cleared: day.cleared };
    }
    return stats;
}

/**
 * 1ゲームが終わった。返り値：{ best }（最高点（ゆっくりは最大連鎖）を更新したか）
 *   やめたとき（途中で新しいゲームを始めたとき）は、回数だけを数える（score は 0 のまま渡す）
 */
export function recordGame(stats, { mode, score = 0, cleared = false, maxChain = 0, hints = 0 }) {
    const row = stats[mode];
    row.played++;
    const updated = { best: false };
    if (mode === 'moves' && cleared) row.cleared++;
    if (hints > 0) return updated;
    if (mode === 'relax') {
        if (maxChain > row.bestChain) {
            row.bestChain = maxChain;
            updated.best = true;
        }
    } else if (score > 0 && (row.best === null || score > row.best)) {
        row.best = score;
        updated.best = true;
    }
    return updated;
}

// 今日の問題を終えた
export function recordDaily(stats, key, { score, cleared }) {
    stats.daily[key] = { score, cleared };
    stats.daily = Object.fromEntries(Object.entries(stats.daily).sort().slice(-DAILY_KEEP));
}

// 今日の問題を続けて遊んだ日数（today か、その前の日で終わる連続）
export function dailyStreak(stats, today) {
    let key = stats.daily[today] ? today : addDays(today, -1);
    let streak = 0;
    while (stats.daily[key]) {
        streak++;
        key = addDays(key, -1);
    }
    return streak;
}

// 時間の表示（'0:42'。1時間を超えたら '1:02:05'）
export function formatTime(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

// 点数の表示（'1,230'）
export const formatScore = (score) => Number(score).toLocaleString('en-US');
