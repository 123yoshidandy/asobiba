/**
 * 今日の問題（日替わり）の日付と進み具合。DOM に触れない
 *
 * 日付は日本時間（JST）で決める。世界のどこで開いても、同じ日なら同じ配置になる
 * 配置は、日付と A・K の設定から決まるシードをもとに、解ける配置を探して決める（solver.js の pickSolvableSeed）
 * 進み具合は1つの保存（golf-solitaire.daily）に持つ：
 *   { key: 'YYYY-MM-DD', games: { plain: 進み具合, wrap: 進み具合 } }（A と K をつなぐ設定ごと）
 *   解きかけ：{ seed, commands, elapsed, hints }
 *   上がった：{ seed, done: { left, ms, hints } }（left は残り枚数。ふつうは 0）
 *   行き詰まって終えた：同じ形で、left が 1 以上
 */

import { seedFromText, normalizeWrap } from './game.js';

const modeKey = (wrap) => (normalizeWrap(wrap) ? 'wrap' : 'plain');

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

// その日・その設定の、配置を探すもとのシード
export const dailyBaseSeed = (key, wrap) => seedFromText(`golf-solitaire-daily-${key}-${modeKey(wrap)}`);

// 成績を送るときの id（同じ日・同じ設定なら同じ）
export const dailyResultId = (key, wrap) => `golf-solitaire-daily-${key}-${modeKey(wrap)}`;

// 保存から、今日（key）の wrap 設定の進み具合を読む。{ status: 'new' | 'playing' | 'done', entry }
export function dailyStatus(saved, key, wrap) {
    const entry = saved && typeof saved === 'object' && saved.key === key ? saved.games?.[modeKey(wrap)] : null;
    if (!entry || typeof entry !== 'object' || !Number.isInteger(entry.seed)) return { status: 'new', entry: null };
    if (entry.done && Number.isFinite(entry.done.ms) && Number.isInteger(entry.done.left)) return { status: 'done', entry };
    if (Array.isArray(entry.commands)) return { status: 'playing', entry };
    return { status: 'new', entry: null };
}

// 進み具合を書き込んだ保存を返す（日付が変わっていたら、前の日の分は捨てる）
export function withDailyEntry(saved, key, wrap, entry) {
    const games = saved && typeof saved === 'object' && saved.key === key && saved.games ? { ...saved.games } : {};
    games[modeKey(wrap)] = entry;
    return { key, games };
}
