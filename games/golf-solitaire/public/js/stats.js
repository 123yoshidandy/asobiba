/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{
 *   modes: {
 *     plain / wrap（A と K をつなぐ設定ごと）: {
 *       free:  { played, won, bestLeft, bestMs }（練習の1ホール。won は全部取れた数。bestLeft は残り枚数の最少、bestMs は全部取れたときの最短）,
 *       round: { played, won, bestTotal }（9ホールのラウンド。won は合計が ROUND_PAR 以下だった数。bestTotal は合計の最少）
 *     }
 *   },
 *   daily: { 'YYYY-MM-DD': { left, ms } }（今日の問題。新しい日から DAILY_KEEP 日分）
 * }
 * 最少の記録は、ヒントを使わなかったときだけ比べる
 */

import { addDays } from './daily.js';
import { ROUND_PAR, normalizeWrap } from './game.js';

export const DAILY_KEEP = 60;

const emptyMode = () => ({ free: { played: 0, won: 0, bestLeft: null, bestMs: null }, round: { played: 0, won: 0, bestTotal: null } });
export const emptyStats = () => ({ modes: { plain: emptyMode(), wrap: emptyMode() }, daily: {} });

export const modeOf = (stats, wrap) => stats.modes[normalizeWrap(wrap) ? 'wrap' : 'plain'];

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
const small = (value) => (Number.isInteger(value) && value >= 0 ? value : null);
const time = (value) => (Number.isFinite(value) && value > 0 ? value : null);

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    const stats = emptyStats();
    if (!raw || typeof raw !== 'object') return stats;
    for (const key of ['plain', 'wrap']) {
        const row = raw.modes?.[key];
        if (!row || typeof row !== 'object') continue;
        const { free, round } = row;
        if (free && typeof free === 'object') stats.modes[key].free = { played: count(free.played), won: count(free.won), bestLeft: small(free.bestLeft), bestMs: time(free.bestMs) };
        if (round && typeof round === 'object') stats.modes[key].round = { played: count(round.played), won: count(round.won), bestTotal: small(round.bestTotal) };
    }
    for (const [key, entry] of Object.entries(raw.daily ?? {})) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(key) && entry && time(entry.ms) && small(entry.left) !== null) stats.daily[key] = { left: entry.left, ms: entry.ms };
    }
    return stats;
}

/**
 * 練習の1ホールが終わった（cleared：全部取れたか。left：残り枚数。やめた回は left を省く）
 * 返り値：{ bestLeft, bestMs }（最少の残り・最短のタイムを更新したか）
 */
export function recordFree(stats, wrap, { cleared = false, left = null, ms = 0, hints = 0 } = {}) {
    const row = modeOf(stats, wrap).free;
    row.played++;
    const updated = { bestLeft: false, bestMs: false };
    if (cleared) row.won++;
    if (left === null || hints > 0) return updated;
    if (row.bestLeft === null || left < row.bestLeft) {
        row.bestLeft = left;
        updated.bestLeft = true;
    }
    if (cleared && (row.bestMs === null || ms < row.bestMs)) {
        row.bestMs = ms;
        updated.bestMs = true;
    }
    return updated;
}

/**
 * 9ホールのラウンドが終わった（total：残り枚数の合計。やめた回は total を省く）
 * 返り値：{ bestTotal }（合計の最少を更新したか）
 */
export function recordRound(stats, wrap, { total = null, hints = 0 } = {}) {
    const row = modeOf(stats, wrap).round;
    row.played++;
    const updated = { bestTotal: false };
    if (total === null) return updated;
    if (total <= ROUND_PAR) row.won++;
    if (hints === 0 && (row.bestTotal === null || total < row.bestTotal)) {
        row.bestTotal = total;
        updated.bestTotal = true;
    }
    return updated;
}

// 今日の問題を終えた
export function recordDaily(stats, key, { left, ms }) {
    stats.daily[key] = { left, ms };
    stats.daily = Object.fromEntries(Object.entries(stats.daily).sort().slice(-DAILY_KEEP));
}

// 今日の問題を、全部取って終えた日が続いている日数（today か、その前の日で終わる連続）
export function dailyStreak(stats, today) {
    const cleared = (key) => stats.daily[key]?.left === 0;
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
