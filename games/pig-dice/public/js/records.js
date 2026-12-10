/**
 * 成績の記録（localStorage）
 * 遊んだ回数・勝った回数・変種ごとの「勝つまでの最短の巡数」・直近10回の履歴を持つ
 * ピッグは点数を競うゲームではないので、点数ではなく勝ち負けと、勝つまでの巡数を記録する
 */

import { loadJson, saveJson } from './safe-storage.js';
import { VARIANT_IDS } from './game.js';

const RECORDS_KEY = 'pig-dice.records';
const RECENT = 10;

const empty = () => ({ plays: 0, wins: 0, fastest: {}, recent: [] });

export function loadRecords() {
    try {
        const saved = loadJson(RECORDS_KEY, null);
        if (!saved || !Number.isFinite(saved.plays) || !Array.isArray(saved.recent)) return empty();
        const fastest = {};
        VARIANT_IDS.forEach(id => { if (Number.isFinite(saved.fastest?.[id])) fastest[id] = saved.fastest[id]; });
        return {
            plays: saved.plays,
            wins: Number.isFinite(saved.wins) ? saved.wins : 0,
            fastest,
            recent: saved.recent.filter(r => r && VARIANT_IDS.includes(r.variant)).slice(0, RECENT)
        };
    } catch {
        return empty();
    }
}

// 1回分を足す。{ records, fastest（その変種で、勝つまでの最短の巡数を更新したか）}
export function addRecord({ variant, rounds, score = 0, opponents = 1, level = null, won = false }, now = new Date()) {
    const records = loadRecords();
    const entry = { date: now.toISOString().slice(0, 10), variant, rounds, score, opponents, level, won };
    records.plays++;
    if (won) records.wins++;
    const previous = records.fastest[variant];
    const fastest = won && (previous === undefined || rounds < previous);
    if (fastest) records.fastest[variant] = rounds;
    records.recent.unshift(entry);
    records.recent = records.recent.slice(0, RECENT);
    saveJson(RECORDS_KEY, records);
    return { records, fastest, won };
}
