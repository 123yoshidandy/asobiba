/**
 * 今日の問題（日替わり）の日付と進み具合。DOM に触れない
 *
 * 日付は日本時間（JST）で決める。世界のどこで開いても、同じ日なら同じ盤になる
 * 盤は、日付と難しさから決まるシードで、最初に開けるマスと、運に頼らず解ける地雷の置き方を探して決める（solver.js の pickLayout）
 * 進み具合は1つの保存（minesweeper.daily）に持つ：
 *   { key: 'YYYY-MM-DD', games: { beginner: 進み具合, intermediate: …, expert: … } }（難しさごと）
 *   解きかけ：{ seed, start, layout, commands, elapsed, hints, undos, tries }
 *   解いた：  { seed, start, layout, done: { ms, hints, undos } }
 */

import { seedFromText, randomCell, normalizeLevel } from './game.js';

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

// その日・その難しさの、盤を探すもとのシード
export const dailyBaseSeed = (key, level) => seedFromText(`minesweeper-daily-${key}-${normalizeLevel(level)}`);

// その日・その難しさで、最初に開けておくマス
export const dailyStart = (key, level) => randomCell(level, dailyBaseSeed(key, level) ^ 0x5BD1E995);

// 成績を送るときの id（同じ日・同じ難しさなら同じ）
export const dailyResultId = (key, level) => `minesweeper-daily-${key}-${normalizeLevel(level)}`;

// 保存から、今日（key）の level の進み具合を読む。{ status: 'new' | 'playing' | 'done', entry }
export function dailyStatus(saved, key, level) {
    const entry = saved && typeof saved === 'object' && saved.key === key ? saved.games?.[normalizeLevel(level)] : null;
    if (!entry || typeof entry !== 'object' || !Number.isInteger(entry.seed) || !Number.isInteger(entry.start) || !Number.isInteger(entry.layout)) return { status: 'new', entry: null };
    if (entry.done && Number.isFinite(entry.done.ms)) return { status: 'done', entry };
    if (Array.isArray(entry.commands)) return { status: 'playing', entry };
    return { status: 'new', entry: null };
}

// 進み具合を書き込んだ保存を返す（日付が変わっていたら、前の日の分は捨てる）
export function withDailyEntry(saved, key, level, entry) {
    const games = saved && typeof saved === 'object' && saved.key === key && saved.games ? { ...saved.games } : {};
    games[normalizeLevel(level)] = entry;
    return { key, games };
}
