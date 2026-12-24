/**
 * 記録（localStorage）
 * 遊んだ回数・勝った回数・勝ったときの手番数（少ないほどよい）の上位10回
 * 札で進む遊び方は、手番の数の出方が違うので、別の記録にする
 */

import { loadJson, saveJson } from './safe-storage.js';

const RECORDS_KEY = 'sugoroku.records';
const TOP = 10;
const keyOf = (move) => (move === 'cards' ? `${RECORDS_KEY}.cards` : RECORDS_KEY);

const empty = () => ({ plays: 0, wins: 0, top: [] });

export function loadRecords(move = 'dice') {
    const saved = loadJson(keyOf(move), null);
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
export function addRecord({ turns, board = null, goalRule = null, opponents = 0, level = null, won = false, move = 'dice' }, now = new Date()) {
    const records = loadRecords(move);
    const previousBest = bestOf(records);
    records.plays++;
    let index = -1;
    if (won) {
        records.wins++;
        const entry = { turns, date: now.toISOString().slice(0, 10), board, goalRule, opponents, level };
        records.top.push(entry);
        // 同じ手番数なら、先に出した記録を上にする
        records.top.sort((a, b) => a.turns - b.turns);
        records.top = records.top.slice(0, TOP);
        index = records.top.indexOf(entry);
    }
    saveJson(keyOf(move), records);
    return { records, rank: index >= 0 ? index + 1 : null, best: won && (previousBest === null || turns < previousBest), turns };
}
