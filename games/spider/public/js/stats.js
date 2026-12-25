/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{
 *   free:  { '1': { played, won, bestMoves, bestMs, bestScore }, '2': { … }, '4': { … } }（マークの種類の数ごと。記録は手数とタイムと点）,
 *   （「札を全部見せる」で遊んだ記録は、free の 'open1'・'open2'・'open4' に分ける。遊んだときに作る）
 *   （小型版の記録は、頭に 's-' を付けた行に分ける。遊んだときに作る）
 *   （スコーピオンの記録は 'scorpion'・'openscorpion' の行。遊んだときに作る）
 *   daily: { 'YYYY-MM-DD:1': { moves, ms, score }（今日の問題。新しい日から DAILY_KEEP 日分）
 * }
 * 最少の手数・最短のタイム・最高の点は、ヒントを使わずに上がったときだけ比べる
 */

import { addDays } from './daily.js';
import { SUIT_COUNTS, normalizeSuits } from './game.js';

export const DAILY_KEEP = 60;
export const rowKey = (suits, open = false, small = false, scorpion = false) => (scorpion
    ? `${open ? 'open' : ''}scorpion`
    : `${small ? 's-' : ''}${open ? 'open' : ''}${normalizeSuits(suits)}`);

const emptyRow = () => ({ played: 0, won: 0, bestMoves: null, bestMs: null, bestScore: null });
export const emptyStats = () => ({ free: Object.fromEntries(SUIT_COUNTS.map(suits => [suits, emptyRow()])), daily: {} });

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
const best = (value) => (Number.isFinite(value) && value > 0 ? value : null);

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    const stats = emptyStats();
    if (!raw || typeof raw !== 'object') return stats;
    const keys = [...SUIT_COUNTS.flatMap(suits => [false, true].flatMap(small => [rowKey(suits, false, small), rowKey(suits, true, small)])), 'scorpion', 'openscorpion'];
    for (const key of keys) {
        const row = raw.free?.[key];
        if (!row || typeof row !== 'object') continue;
        stats.free[key] = { played: count(row.played), won: count(row.won), bestMoves: best(row.bestMoves), bestMs: best(row.bestMs), bestScore: best(row.bestScore) };
    }
    for (const [key, row] of Object.entries(raw.daily ?? {})) {
        if (/^\d{4}-\d{2}-\d{2}:[124]$/.test(key) && row && best(row.ms) && best(row.moves)) stats.daily[key] = { moves: row.moves, ms: row.ms, score: best(row.score) ?? 0 };
    }
    return stats;
}

export const freeRow = (stats, suits, open = false, small = false, scorpion = false) => (stats.free[rowKey(suits, open, small, scorpion)] ??= emptyRow());

/**
 * 1ゲームが終わった（won：上がったか。上がらずにやめたら false）
 * 返り値：{ bestMoves, bestMs, bestScore }（最少の手数・最短のタイム・最高の点を更新したか）
 */
export function recordGame(stats, suits, { won, moves = 0, ms = 0, score = 0, hints = 0, open = false, small = false, scorpion = false }) {
    const row = freeRow(stats, suits, open, small, scorpion);
    row.played++;
    const updated = { bestMoves: false, bestMs: false, bestScore: false };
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
    if (row.bestScore === null || score > row.bestScore) {
        row.bestScore = score;
        updated.bestScore = true;
    }
    return updated;
}

// 今日の問題を上がった
export function recordDaily(stats, key, suits, { moves, ms, score = 0 }) {
    stats.daily[`${key}:${normalizeSuits(suits)}`] = { moves, ms, score };
    stats.daily = Object.fromEntries(Object.entries(stats.daily).sort().slice(-DAILY_KEEP * SUIT_COUNTS.length));
}

// 今日の問題を続けて上がった日数（マークの種類の数はどれでもよい。today か、その前の日で終わる連続）
export function dailyStreak(stats, today) {
    const cleared = (key) => SUIT_COUNTS.some(suits => stats.daily[`${key}:${suits}`]);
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
