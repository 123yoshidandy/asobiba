/**
 * 記録（localStorage）
 * 遊んだ回数・勝った回数・勝ったときの玉の数（少ないほど早い）の、形ごとの上位10回
 * top は1つの並びのまま持つ（前の版の保存もそのまま読める）
 */

import { loadJson, saveJson } from './safe-storage.js';

const RECORDS_KEY = 'bingo.records';
const TOP = 10;

const empty = () => ({ plays: 0, wins: 0, top: [] });

// 玉の少ない順の並びから、形ごとに上位だけを残す
const trimByMode = (list) => {
    const counts = new Map();
    return list.filter(r => {
        const n = (counts.get(r.mode ?? null) ?? 0) + 1;
        counts.set(r.mode ?? null, n);
        return n <= TOP;
    });
};

export function loadRecords() {
    const saved = loadJson(RECORDS_KEY, null);
    if (!saved || !Array.isArray(saved.top) || !Number.isFinite(saved.plays)) return empty();
    return {
        plays: saved.plays,
        wins: Number.isFinite(saved.wins) ? saved.wins : 0,
        top: trimByMode(saved.top.filter(r => Number.isFinite(r?.balls)))
    };
}

// いちばん少ない玉の数（勝ったことがなければ null）。形ごとに玉の数が違うので、形を指定すると、その形の中での最少
export const bestOf = (records, mode = null) => {
    const list = mode ? records.top.filter(r => r.mode === mode) : records.top;
    return list.length > 0 ? Math.min(...list.map(r => r.balls)) : null;
};

// 1回分を足す。{ records, rank（その形の上位に入った順位。入らない・負けたときは null）, best（最少の玉の数を更新したか）, balls }
export function addRecord({ balls, mode = null, cards = null, opponents = 0, level = null, auto = false, won = false }, now = new Date()) {
    const records = loadRecords();
    const previousBest = bestOf(records, mode);
    records.plays++;
    let index = -1;
    if (won) {
        records.wins++;
        const entry = { balls, date: now.toISOString().slice(0, 10), mode, cards, opponents, level, auto };
        records.top.push(entry);
        // 同じ玉の数なら、先に出した記録を上にする
        records.top.sort((a, b) => a.balls - b.balls);
        records.top = trimByMode(records.top);
        index = records.top.filter(r => r.mode === mode).indexOf(entry);
    }
    saveJson(RECORDS_KEY, records);
    return { records, rank: index >= 0 ? index + 1 : null, best: won && (previousBest === null || balls < previousBest), balls };
}
