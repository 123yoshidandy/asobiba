/**
 * 遊んだ記録（端末に保存する。DOM に触れない）
 *
 * stats：{ rule, played, best: { '<モード>.<速さ>': { played, bestScore, bestLength } }, previous: { '<モード>.<速さ>': { bestScore, bestLength } } }
 *   モード 3 つ × 速さ 3 つ = 9 通りごとに、最高得点と、いちばん長くなったときの長さを残す
 *   rule は速さの上がり方の版。版が上がったら、前の版の最高は previous に移し、best は新しく数え直す（同じ点の重みが違うため）
 * 1ゲームは、終わりまで遊んだとき（ぶつかった・盤がうまった。途中でやめたものは数えない）
 */

import { FPS, MODE_IDS, SPEED_IDS } from './game.js';

const count = (value) => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0);

export const RULE = 2;   // 1：エサを食べるごとに速くなる ／ 2：レベルが上がるごとに一段ずつ速くなる

export const keyOf = (mode, speed) => `${mode}.${speed}`;
const emptyBest = () => ({ played: 0, bestScore: 0, bestLength: 0 });

export const emptyStats = () => {
    const best = {};
    for (const mode of MODE_IDS) for (const speed of SPEED_IDS) best[keyOf(mode, speed)] = emptyBest();
    return { rule: RULE, played: 0, best, previous: {} };
};

// 保存から読んだ値を、決まった形にそろえる（壊れた値でも投げない）
export function normalizeStats(raw) {
    const base = emptyStats();
    if (!raw || typeof raw !== 'object') return base;
    base.played = count(raw.played);
    const objectOf = (value) => (value && typeof value === 'object' ? value : {});
    const current = raw.rule === RULE;
    const saved = objectOf(raw.best);
    const old = current ? objectOf(raw.previous) : saved;
    for (const key of Object.keys(base.best)) {
        const before = objectOf(old[key]);
        if (count(before.bestScore) > 0) base.previous[key] = { bestScore: count(before.bestScore), bestLength: count(before.bestLength) };
        if (!current) continue;
        const item = objectOf(saved[key]);
        base.best[key] = { played: count(item.played), bestScore: count(item.bestScore), bestLength: count(item.bestLength) };
    }
    // クリアした面（速さごと）
    for (const speed of SPEED_IDS) {
        const list = objectOf(raw.cleared)[speed];
        if (Array.isArray(list) && list.length) (base.cleared ??= {})[speed] = list.filter(Number.isInteger);
    }
    return base;
}

/**
 * 1ゲームが終わった（result は game.js の summary）。返り値：{ best }（その組の最高得点を更新したか）
 * 得点 0 のゲームは、最高を更新しない（回数は数える）
 */
export function recordGame(stats, result) {
    const item = stats.best[keyOf(result.mode, result.speed)];
    if (!item) return { best: false };
    stats.played++;
    item.played++;
    if (result.cleared) {
        const list = ((stats.cleared ??= {})[result.speed] ??= []);
        if (!list.includes(result.stage)) list.push(result.stage);
    }
    const score = count(result.score);
    item.bestLength = Math.max(item.bestLength, count(result.maxLength));
    if (score > item.bestScore) {
        item.bestScore = score;
        return { best: true };
    }
    return { best: false };
}

// 点の表示（'12,340'）
export const formatScore = (score) => Math.floor(score).toLocaleString('en-US');

// 時間の表示（フレームから '1:05'。端数は切り捨て）
export function formatClock(frames) {
    const total = Math.floor(Math.max(0, frames) / FPS);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// タイトル画面の「最高」の一言
export function bestText(stats, mode, speed) {
    const item = stats.best[keyOf(mode, speed)];
    if (!item || !item.played) return 'まだ遊んでいません';
    return `最高 ${formatScore(item.bestScore)} 点（長さ ${item.bestLength}）`;
}

// 速さの上がり方が変わる前の最高（なければ空）
export function previousText(stats, mode, speed) {
    const item = stats.previous[keyOf(mode, speed)];
    return item ? `前の速さのときの最高 ${formatScore(item.bestScore)} 点` : '';
}
