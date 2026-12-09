/**
 * 今日の問題（日替わり）の日付と進み具合。DOM に触れない
 *
 * 日付は日本時間（JST）で決める。世界のどこで開いても、同じ日なら同じ配札の10回になる
 * 配札は、日付から決まるシード（dailySeed）で決まる。5枚賭けで固定し、ダブルアップはなし、9/6 のフルペイ。初めのクレジットは1000
 * 進み具合は1つの保存（video-poker.daily）に持つ：
 *   { key: 'YYYY-MM-DD', commands: [...], hints: 回数 }（解きかけ）
 *   { key: 'YYYY-MM-DD', done: { credits, hints } }（終えた）
 */

import { seedFromText, DAILY_ROUNDS, DAILY_BET, DEFAULT_PAYTABLE } from './game.js';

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

// その日の配札のシード
export const dailySeed = (key) => seedFromText(`video-poker-daily-${key}`);

// 今日の問題の局面を作る設定
export const dailyOptions = (key) => ({ seed: dailySeed(key), rounds: DAILY_ROUNDS, paytable: DEFAULT_PAYTABLE, double: false, fixedBet: DAILY_BET });

// 成績を送るときの id（同じ日なら同じ）
export const dailyResultId = (key) => `video-poker-daily-${key}`;

// 保存から、今日（key）の進み具合を読む。{ status: 'new' | 'playing' | 'done', entry }
export function dailyStatus(saved, key) {
    if (!saved || typeof saved !== 'object' || saved.key !== key) return { status: 'new', entry: null };
    if (saved.done && Number.isInteger(saved.done.credits) && saved.done.credits >= 0) return { status: 'done', entry: saved };
    if (Array.isArray(saved.commands)) return { status: 'playing', entry: saved };
    return { status: 'new', entry: null };
}
