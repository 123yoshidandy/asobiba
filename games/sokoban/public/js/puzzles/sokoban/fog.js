/**
 * 霧の中で解く遊び方（1人用だけ）。DOM に触れない
 * 画面の土台（puzzle-kit の写し）は遊び方の違いを知らないので、霧かどうかは問題のシードに持たせる
 * （保存した続き・解き直しでも、同じ見え方になる）。オンラインのシードは 2^31 未満なので、霧にならない
 */

import { loadJson, saveJson } from '../../safe-storage.js';

export const FOG_BASE = 2 ** 40; // これ以上のシードは霧の面（乱数のシードは 2^32 未満）
export const FOG_RADIUS = 2;     // 自分を中心に、この数のマスまで見える（5×5）
export const SETTING_KEY = 'sokoban.fog';
const STATS_KEY = 'sokoban.stats';

export const isFogSeed = (seed) => Number(seed) >= FOG_BASE;
export const loadFog = () => loadJson(SETTING_KEY, false) === true;
export const saveFog = (on) => saveJson(SETTING_KEY, Boolean(on));

// マス cell のまわりの見えるマス（番号は 行 * 幅 + 列）を set に足す
export function addAround(set, cell, width, height) {
    const row = Math.floor(cell / width);
    const col = cell % width;
    for (let r = Math.max(0, row - FOG_RADIUS); r <= Math.min(height - 1, row + FOG_RADIUS); r++) {
        for (let c = Math.max(0, col - FOG_RADIUS); c <= Math.min(width - 1, col + FOG_RADIUS); c++) set.add(r * width + c);
    }
    return set;
}

/**
 * 霧の中で解いた時間は、全部見える遊びの最短に数えない（解いた数には入る）。
 * 解ける手を送る直前に呼び、送ったあと返る関数を呼ぶ。その間は最短を 0 にして「更新」を起こさず、あとで元に戻す
 */
export function holdBest(difficulty) {
    const before = loadJson(STATS_KEY, null) ?? {};
    const row = before.free?.[difficulty];
    const best = row?.best ?? null;
    saveJson(STATS_KEY, { ...before, free: { ...before.free, [difficulty]: { solved: row?.solved ?? 0, best: 0 } } });
    return () => {
        const after = loadJson(STATS_KEY, null);
        if (!after?.free?.[difficulty]) return;
        after.free[difficulty].best = best;
        saveJson(STATS_KEY, after);
    };
}
