/**
 * 遊んだ記録（端末に保存する。DOM に触れない）。コースごとに { played, wins, best }
 * best は、いちばん速いゴールの時間（刻み。0 はまだない）
 */

import { COURSE_IDS, timeText } from './game.js';

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
const entryOf = (raw) => ({ played: count(raw?.played), wins: count(raw?.wins), best: count(raw?.best) });

export const normalizeStats = (raw) => Object.fromEntries(COURSE_IDS.map(course => [course, entryOf(raw?.[course])]));

// 終わった回を記録する。outcome：{ time, won }（time が 0 はゴールしていない）。戻り値：{ best }
export function recordGame(stats, course, { time, won }) {
    const entry = stats[course];
    entry.played++;
    if (won) entry.wins++;
    const best = count(time) > 0 && (!entry.best || time < entry.best);
    if (best) entry.best = count(time);
    return { best };
}

export function bestText(stats, course) {
    const s = stats[course] ?? stats[COURSE_IDS[0]];
    return s.best ? `このコースの最高 ${timeText(s.best)}・1位 ${s.wins} 回` : 'このコースはまだゴールの記録がありません';
}
