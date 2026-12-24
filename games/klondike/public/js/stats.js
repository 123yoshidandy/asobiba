/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{
 *   free:  { '1': { played, won, bestMoves, bestMs }, '3': { … } }（めくる枚数ごと。記録は手数とタイム）,
 *   （「札を全部見せる」で遊んだ記録は、free の 'open1'・'open3' に分ける。遊んだときに作る）
 *   （2組のトランプの記録は、頭に 'd2-' を付けた行に分ける。遊んだときに作る）
 *   （ベガスの記録は 'vegas1'・'vegas3' の行。points は点の累計。遊んだときに作る）
 *   daily: { 'YYYY-MM-DD:1': { moves, ms } }（今日の問題。新しい日から DAILY_KEEP 日分）
 * }
 * 最少の手数と最短のタイムは、ヒントを使わずに上がったときだけ比べる
 */

import { addDays } from './daily.js';
import { DRAW_COUNTS, normalizeDraw } from './game.js';

export const DAILY_KEEP = 60;

export const rowKey = (draw, open = false, decks = 1) => `${decks === 2 ? 'd2-' : ''}${open ? 'open' : ''}${normalizeDraw(draw)}`;
export const freeRow = (stats, draw, open = false, decks = 1) => (stats.free[rowKey(draw, open, decks)] ??= emptyRow());

export const vegasKey = (draw) => `vegas${normalizeDraw(draw)}`;
export const vegasRow = (stats, draw) => (stats.free[vegasKey(draw)] ??= { ...emptyRow(), points: 0 });

// ベガスの1ゲームが終わった：点を累計に足す（最少の手数とタイムは、上がったときだけ）
export function recordVegas(stats, draw, { won, score, moves = 0, ms = 0, hints = 0 }) {
    const row = vegasRow(stats, draw);
    row.points += score;
    return recordRow(row, { won, moves, ms, hints });
}

const emptyRow = () => ({ played: 0, won: 0, bestMoves: null, bestMs: null });
export const emptyStats = () => ({ free: Object.fromEntries(DRAW_COUNTS.map(draw => [draw, emptyRow()])), daily: {} });

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
const best = (value) => (Number.isFinite(value) && value > 0 ? value : null);

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    const stats = emptyStats();
    if (!raw || typeof raw !== 'object') return stats;
    for (const draw of [1, 2].flatMap(decks => [false, true].flatMap(open => DRAW_COUNTS.map(n => rowKey(n, open, decks))))) {
        const row = raw.free?.[draw];
        if (!row || typeof row !== 'object') continue;
        stats.free[draw] = { played: count(row.played), won: count(row.won), bestMoves: best(row.bestMoves), bestMs: best(row.bestMs) };
    }
    for (const key of DRAW_COUNTS.map(vegasKey)) {
        const row = raw.free?.[key];
        if (!row || typeof row !== 'object') continue;
        stats.free[key] = { played: count(row.played), won: count(row.won), bestMoves: best(row.bestMoves), bestMs: best(row.bestMs), points: Number.isInteger(row.points) ? row.points : 0 };
    }
    for (const [key, row] of Object.entries(raw.daily ?? {})) {
        if (/^\d{4}-\d{2}-\d{2}:[13]$/.test(key) && row && best(row.ms) && best(row.moves)) stats.daily[key] = { moves: row.moves, ms: row.ms };
    }
    return stats;
}

/**
 * 1ゲームが終わった（won：上がったか。上がらずにやめたら false）
 * 返り値：{ bestMoves, bestMs }（最少の手数・最短のタイムを更新したか）
 */
export function recordGame(stats, draw, { won, moves = 0, ms = 0, hints = 0, open = false, decks = 1 }) {
    return recordRow(freeRow(stats, draw, open, decks), { won, moves, ms, hints });
}

function recordRow(row, { won, moves, ms, hints }) {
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
export function recordDaily(stats, key, draw, { moves, ms }) {
    stats.daily[`${key}:${normalizeDraw(draw)}`] = { moves, ms };
    stats.daily = Object.fromEntries(Object.entries(stats.daily).sort().slice(-DAILY_KEEP * DRAW_COUNTS.length));
}

// 今日の問題を続けて上がった日数（めくる枚数はどちらでもよい。today か、その前の日で終わる連続）
export function dailyStreak(stats, today) {
    const cleared = (key) => DRAW_COUNTS.some(draw => stats.daily[`${key}:${draw}`]);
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
