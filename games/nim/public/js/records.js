/**
 * 成績の記録（localStorage）
 * 遊んだ回数・勝った回数・連勝（今と最高）・直近10回の履歴を持つ
 * ニムは点数を競うゲームではないので、点数ではなく勝ち負けを記録する
 */

import { loadJson, saveJson } from './safe-storage.js';
import { normalizeRule, normalizePiles, normalizeLimit, normalizeLayout } from './game.js';
import { normalizeLevel } from './cpu-player.js';

const RECORDS_KEY = 'nim.records';
const RECENT = 10;

const empty = () => ({ plays: 0, wins: 0, streak: 0, bestStreak: 0, recent: [] });
const count = (value) => (Number.isFinite(value) && value >= 0 ? value : 0);

export function loadRecords() {
    try {
        const saved = loadJson(RECORDS_KEY, null);
        if (!saved || !Number.isFinite(saved.plays) || !Array.isArray(saved.recent)) return empty();
        return {
            plays: saved.plays,
            wins: count(saved.wins),
            streak: count(saved.streak),
            bestStreak: count(saved.bestStreak),
            recent: saved.recent.filter(r => r && typeof r === 'object').slice(0, RECENT).map(r => ({
                date: typeof r.date === 'string' ? r.date : '',
                rule: normalizeRule(r.rule),
                piles: normalizePiles(r.piles),
                layout: normalizeLayout(r.layout),
                limit: normalizeLimit(r.limit),
                moves: count(r.moves),
                level: normalizeLevel(r.level),
                won: Boolean(r.won)
            }))
        };
    } catch {
        return empty();
    }
}

// 1回分を足す。{ records, bestStreak（連勝の最高を更新したか）, won }
export function addRecord({ rule = 'normal', piles = 3, layout = 'standard', limit = 0, moves = 0, level = null, won = false }, now = new Date()) {
    const records = loadRecords();
    const entry = { date: now.toISOString().slice(0, 10), rule, piles, layout, limit, moves, level, won };
    records.plays++;
    records.streak = won ? records.streak + 1 : 0;
    if (won) records.wins++;
    const bestStreak = won && records.streak > records.bestStreak && records.streak >= 2;
    if (records.streak > records.bestStreak) records.bestStreak = records.streak;
    records.recent.unshift(entry);
    records.recent = records.recent.slice(0, RECENT);
    saveJson(RECORDS_KEY, records);
    return { records, bestStreak, won };
}
