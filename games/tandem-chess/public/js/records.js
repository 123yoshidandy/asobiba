/**
 * 記録（localStorage）：CPU の強さごとの、遊んだ回数と勝った回数
 */

import { loadJson, saveJson } from './safe-storage.js';
import { LEVELS, normalizeLevel } from './cpu-player.js';

const RECORDS_KEY = 'tandem-chess.records';

export function loadRecords() {
    const saved = loadJson(RECORDS_KEY, null);
    const count = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
    return Object.fromEntries(Object.keys(LEVELS).map(level => [level, { plays: count(saved?.[level]?.plays), wins: count(saved?.[level]?.wins) }]));
}

export function addRecord({ level, won }) {
    const records = loadRecords();
    const entry = records[normalizeLevel(level)];
    entry.plays++;
    if (won) entry.wins++;
    saveJson(RECORDS_KEY, records);
    return records;
}
