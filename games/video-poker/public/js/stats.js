/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{
 *   free:  { '50': { played, won, bestCredits, bestPayout }, '100': { … }, '200': { … } }（決めた回数ごと）,
 *   （デュースワイルドの記録は、free の 'w50'・'w100'・'w200' に分ける。遊んだときに作る）
 *   hints: ヒントを使った回数の合計,
 *   daily: { 'YYYY-MM-DD': { credits, hints } }（今日の問題。新しい日から DAILY_KEEP 日分）
 * }
 * 最後のクレジットの最高は、ヒントを使わずに終えたときだけ比べる。1回の配当の最高は、ヒントを使ったハンドでも数える
 */

import { addDays } from './daily.js';
import { ROUND_CHOICES, normalizeRounds, START_CREDITS } from './game.js';

export const DAILY_KEEP = 60;

const emptyRow = () => ({ played: 0, won: 0, bestCredits: null, bestPayout: 0 });
export const emptyStats = () => ({ free: Object.fromEntries(ROUND_CHOICES.map(rounds => [rounds, emptyRow()])), hints: 0, daily: {} });

export const rowKey = (rounds, wild = false) => `${wild ? 'w' : ''}${normalizeRounds(rounds)}`;
export const freeRow = (stats, rounds, wild = false) => (stats.free[rowKey(rounds, wild)] ??= emptyRow());

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
const credits = (value) => (Number.isInteger(value) && value >= 0 ? value : null);

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    const stats = emptyStats();
    if (!raw || typeof raw !== 'object') return stats;
    for (const rounds of ROUND_CHOICES.flatMap(n => [rowKey(n), rowKey(n, true)])) {
        const row = raw.free?.[rounds];
        if (!row || typeof row !== 'object') continue;
        stats.free[rounds] = { played: count(row.played), won: count(row.won), bestCredits: credits(row.bestCredits), bestPayout: count(row.bestPayout) };
    }
    stats.hints = count(raw.hints);
    for (const [key, row] of Object.entries(raw.daily ?? {})) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(key) && row && credits(row.credits) !== null) stats.daily[key] = { credits: row.credits, hints: count(row.hints) };
    }
    return stats;
}

/**
 * 1回の遊び（決めた回数まで、またはクレジットが尽きるまで）が終わった
 * outcome：{ won（最後のクレジットが初めより多いか。途中でやめたら false）, credits（最後のクレジット）, bestPayout, hints, finished（最後まで遊んだか） }
 * 返り値：{ bestCredits }（最後のクレジットの最高を更新したか）
 */
export function recordGame(stats, rounds, { won, credits: last = 0, bestPayout = 0, hints = 0, wild = false }) {
    const row = freeRow(stats, rounds, wild);
    row.played++;
    if (hints === 0) row.bestPayout = Math.max(row.bestPayout, bestPayout); // 最高は、ヒントを使わない回だけ
    const updated = { bestCredits: false };
    if (!won) return updated;
    row.won++;
    if (hints > 0) return updated;
    if (row.bestCredits === null || last > row.bestCredits) {
        row.bestCredits = last;
        updated.bestCredits = true;
    }
    return updated;
}

// ヒントを1回使った
export function recordHint(stats) {
    stats.hints++;
}

// 今日の問題を終えた
export function recordDaily(stats, key, { credits: last, hints = 0 }) {
    stats.daily[key] = { credits: last, hints };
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

// 初めからの増減（'+120'・'-300'・'±0'）
export function formatDelta(last, start = START_CREDITS) {
    const delta = last - start;
    return delta > 0 ? `+${delta}` : delta < 0 ? `−${-delta}` : '±0';
}
