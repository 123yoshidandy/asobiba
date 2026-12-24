/**
 * 霧の中で解く遊び方。DOM に触れない
 * 霧かどうかは問題のシードに持たせる（index.js の variants。保存した続き・解き直し・オンラインでも、同じ見え方になる）
 */

import { loadJson, saveJson } from '../../safe-storage.js';

export const FOG_BASE = 2 ** 40; // これ以上のシードは霧の面（乱数のシードは 2^32 未満）
export const FOG_RADIUS = 2;     // 自分を中心に、この数のマスまで見える（5×5）
export const SETTING_KEY = 'sokoban.fog';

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
