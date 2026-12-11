/**
 * 今日の問題（日替わり）の日付と進み具合。DOM に触れない
 *
 * 日付は日本時間（JST）で決める。世界のどこで開いても、同じ日なら同じ配置になる
 * 配置は、日付から決まるシードをもとに、解ける配置を探して決める（solver.js の pickSolvableSeed）
 * 進み具合は1つの保存（monte-carlo.daily）に持つ。日付が変わったら、前の日の分は読まない：
 *   解きかけ：{ key: 'YYYY-MM-DD', seed, commands, elapsed, hints }
 *   上がった：{ key: 'YYYY-MM-DD', seed, done: { ms, hints } }
 */

import { seedFromText } from './game.js';

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const isDateKey = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

// 日本時間の日付 'YYYY-MM-DD'（now はミリ秒か Date）
export function jstDateKey(now = Date.now()) {
    const ms = now instanceof Date ? now.getTime() : Number(now);
    return new Date(ms + JST_OFFSET_MS).toISOString().slice(0, 10);
}

// 'YYYY-MM-DD' の days 日あと（負なら前）
export function addDays(key, days) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d) + days * DAY_MS).toISOString().slice(0, 10);
}

// 表示用の日付（'12月9日'）
export function dateLabel(key) {
    const [, m, d] = key.split('-').map(Number);
    return `${m}月${d}日`;
}

// その日の、配置を探すもとのシード
export const dailyBaseSeed = (key) => seedFromText(`monte-carlo-daily-${key}`);

// 成績を送るときの id（同じ日なら同じ）
export const dailyResultId = (key) => `monte-carlo-daily-${key}`;

// 保存から、今日（key）の進み具合を読む。{ status: 'new' | 'playing' | 'done', entry }
export function dailyStatus(saved, key) {
    const entry = saved && typeof saved === 'object' && saved.key === key ? saved : null;
    if (!entry || !Number.isInteger(entry.seed)) return { status: 'new', entry: null };
    if (entry.done && typeof entry.done === 'object' && Number.isFinite(entry.done.ms)) return { status: 'done', entry };
    if (Array.isArray(entry.commands)) return { status: 'playing', entry };
    return { status: 'new', entry: null };
}
