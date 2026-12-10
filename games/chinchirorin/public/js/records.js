/**
 * 成績の記録（localStorage）
 * 上位10回の最終の持ち点と日付、遊んだ回数、勝った回数、平均を出すための合計を持つ
 */

import { loadJson, saveJson } from './safe-storage.js';

const RECORDS_KEY = 'chinchirorin.records';
const TOP = 10;

const empty = () => ({ plays: 0, sum: 0, wins: 0, top: [] });

export function loadRecords() {
    const saved = loadJson(RECORDS_KEY, null);
    if (!saved || !Array.isArray(saved.top) || !Number.isFinite(saved.plays) || !Number.isFinite(saved.sum)) return empty();
    return { plays: saved.plays, sum: saved.sum, wins: Number.isFinite(saved.wins) ? saved.wins : 0, top: saved.top.filter(r => Number.isFinite(r?.score)).slice(0, TOP) };
}

export const bestOf = (records) => records.top[0]?.score ?? null;

// 1回分を足す。{ records, rank（上位に入った順位。入らなければ null）, best（自己ベストを更新したか）}
export function addRecord({ score, opponents = 0, level = null, won = false }, now = new Date()) {
    const records = loadRecords();
    const previousBest = bestOf(records);
    const entry = { score, date: now.toISOString().slice(0, 10), opponents, level, won };
    records.plays++;
    records.sum += score;
    if (won) records.wins++;
    records.top.push(entry);
    // 同じ点数なら、先に出した記録を上にする
    records.top.sort((a, b) => b.score - a.score);
    records.top = records.top.slice(0, TOP);
    const index = records.top.indexOf(entry);
    saveJson(RECORDS_KEY, records);
    return { records, rank: index >= 0 ? index + 1 : null, best: previousBest === null || score > previousBest, score };
}
