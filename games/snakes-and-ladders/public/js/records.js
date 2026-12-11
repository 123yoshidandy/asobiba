/**
 * 記録（localStorage）
 * 遊んだ回数・勝った回数・勝ったときの手番数（少ないほどよい）の上位10回
 */

import { loadJson, saveJson } from './safe-storage.js';

const RECORDS_KEY = 'snakes-and-ladders.records';
const TOP = 10;

const empty = () => ({ plays: 0, wins: 0, top: [] });

export function loadRecords() {
    const saved = loadJson(RECORDS_KEY, null);
    if (!saved || !Array.isArray(saved.top) || !Number.isFinite(saved.plays)) return empty();
    return {
        plays: saved.plays,
        wins: Number.isFinite(saved.wins) ? saved.wins : 0,
        top: saved.top.filter(r => Number.isFinite(r?.turns)).slice(0, TOP)
    };
}

// いちばん少ない手番数（勝ったことがなければ null）
export const bestOf = (records) => records.top[0]?.turns ?? null;

// 1回分を足す。{ records, rank（上位に入った順位。入らない・負けたときは null）, best（最少の手番数を更新したか）}
export function addRecord({ turns, board = null, goalRule = null, tickets = null, opponents = 0, level = null, won = false }, now = new Date()) {
    const records = loadRecords();
    const previousBest = bestOf(records);
    records.plays++;
    let index = -1;
    if (won) {
        records.wins++;
        const entry = { turns, date: now.toISOString().slice(0, 10), board, goalRule, tickets, opponents, level };
        records.top.push(entry);
        // 同じ手番数なら、先に出した記録を上にする
        records.top.sort((a, b) => a.turns - b.turns);
        records.top = records.top.slice(0, TOP);
        index = records.top.indexOf(entry);
    }
    saveJson(RECORDS_KEY, records);
    return { records, rank: index >= 0 ? index + 1 : null, best: won && (previousBest === null || turns < previousBest), turns };
}
