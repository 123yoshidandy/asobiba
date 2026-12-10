/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{ <難しさ>: { played（終わりまで遊んだ数）, won（目標を作った数）, bestScore（最高の得点）, bestTile（最大のタイル） } }
 * ベストは、ヒントも「1手戻す」も使わずに遊んだゲームだけで比べる
 * 得点とタイルは、動かすたびに更新する（途中でやめても、そこまでの記録は残る）。回数は、終わったときに数える
 */

import { LEVEL_IDS, normalizeLevel } from './game.js';

const emptyRow = () => ({ played: 0, won: 0, bestScore: 0, bestTile: 0 });
export const emptyStats = () => Object.fromEntries(LEVEL_IDS.map(level => [level, emptyRow()]));

const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    const stats = emptyStats();
    if (!raw || typeof raw !== 'object') return stats;
    for (const level of LEVEL_IDS) {
        const row = raw[level];
        if (!row || typeof row !== 'object') continue;
        stats[level] = { played: count(row.played), won: count(row.won), bestScore: count(row.bestScore), bestTile: count(row.bestTile) };
    }
    return stats;
}

/**
 * 動かしたあとの得点・最大のタイルを、ベストと比べる
 * assisted：ヒントか「1手戻す」を使った。返り値：{ score, tile }（それぞれ更新したか）
 */
export function recordProgress(stats, level, { score, tile, assisted = false }) {
    const row = stats[normalizeLevel(level)];
    const updated = { score: false, tile: false };
    if (assisted) return updated;
    if (score > row.bestScore) { row.bestScore = score; updated.score = true; }
    if (tile > row.bestTile) { row.bestTile = tile; updated.tile = true; }
    return updated;
}

// 1ゲームが終わった（won：目標を作ったか）
export function recordGame(stats, level, { won }) {
    const row = stats[normalizeLevel(level)];
    row.played++;
    if (won) row.won++;
}

// 得点の表示（3桁ごとに区切る）
export const formatScore = (n) => Number(n).toLocaleString('en-US');
