/**
 * 曲と難しさごとの最高記録（端末に保存する。DOM に触れない）
 *   { '曲:難しさ': { played, score, combo, full } }
 */

import { SONGS } from './songs.js';
import { LEVELS, MAX_SCORE, rankOf } from './game.js';

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);
export const recordKey = (song, level) => `${song}:${level}`;

export function normalizeStats(raw) {
    const stats = {};
    for (const { id } of SONGS) {
        for (const level of LEVELS) {
            const entry = raw?.[recordKey(id, level)];
            stats[recordKey(id, level)] = {
                played: count(entry?.played),
                score: Math.min(MAX_SCORE, count(entry?.score)),
                combo: count(entry?.combo),
                full: entry?.full === true
            };
        }
    }
    return stats;
}

// 終わった曲を記録する。戻り値：{ best }（最高得点を更新した）
export function recordGame(stats, song, level, { score, combo, full }) {
    const entry = stats[recordKey(song, level)];
    if (!entry) return { best: false };
    entry.played++;
    entry.combo = Math.max(entry.combo, combo);
    entry.full = entry.full || full;
    const best = score > entry.score;
    if (best) entry.score = score;
    return { best };
}

export const formatScore = (score) => Math.floor(score).toLocaleString('en-US');

export function bestText(stats, song, level) {
    const entry = stats[recordKey(song, level)];
    if (!entry?.played) return 'まだ記録がありません';
    return `最高 ${formatScore(entry.score)}（${rankOf(entry.score / MAX_SCORE)}）${entry.full ? '・全部つないだ' : `・${entry.combo} コンボ`}`;
}
