/**
 * 記録（localStorage）
 * 遊んだ回数・勝った回数・コースごとの、勝ったときに振った回数の少ない上位5回
 */

import { loadJson, saveJson } from './safe-storage.js';
import { COURSE_IDS, normalizeCourse } from './course.js';

const RECORDS_KEY = 'mawari-shogi.records';
const TOP = 5;

export function loadRecords() {
    const saved = loadJson(RECORDS_KEY, null);
    const list = (course) => (Array.isArray(saved?.top?.[course]) ? saved.top[course].filter(r => Number.isFinite(r?.turns)).slice(0, TOP) : []);
    return {
        plays: Number.isFinite(saved?.plays) ? saved.plays : 0,
        wins: Number.isFinite(saved?.wins) ? saved.wins : 0,
        top: Object.fromEntries(COURSE_IDS.map(course => [course, list(course)]))
    };
}

export const bestOf = (records, course) => records.top[normalizeCourse(course)][0]?.turns ?? null;

// 1回分を足す。{ records, best（そのコースの最少を更新したか）}
export function addRecord({ turns, course, opponents = 0, won = false }, now = new Date()) {
    const records = loadRecords();
    const id = normalizeCourse(course);
    const previous = bestOf(records, id);
    records.plays++;
    if (won) {
        records.wins++;
        records.top[id].push({ turns, opponents, date: now.toISOString().slice(0, 10) });
        records.top[id].sort((a, b) => a.turns - b.turns);
        records.top[id] = records.top[id].slice(0, TOP);
    }
    saveJson(RECORDS_KEY, records);
    return { records, best: won && (previous === null || turns < previous) };
}
