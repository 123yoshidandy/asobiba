/**
 * 遊んだ記録（端末に保存する。DOM に触れない）：難しさごとの { cleared, perfect（はずれもヒントもなし） }
 */

import { LEVELS } from './game.js';

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);

export const normalizeStats = (raw) => Object.fromEntries(Object.keys(LEVELS).map(level => [level, { cleared: count(raw?.[level]?.cleared), perfect: count(raw?.[level]?.perfect) }]));

export function recordClear(stats, game) {
    const entry = stats[game.level];
    entry.cleared++;
    const perfect = game.misses === 0 && game.hinted.length === 0;
    if (perfect) entry.perfect++;
    return { perfect };
}

export function recordText(stats, level) {
    const entry = stats[level];
    return entry.cleared ? `${LEVELS[level].name}：${entry.cleared}回できた（はずれ・ヒントなし ${entry.perfect}回）` : `${LEVELS[level].name}：まだ記録がありません`;
}
