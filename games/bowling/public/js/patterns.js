/**
 * 「1投勝負」のピンの並び。10 回の並びは、ゲームのシードから決まる（全員が同じ並びに投げる）
 * ピンは 1〜10 番。残ったピンの形（スペアの練習になる形）から選ぶ
 */

import { createRandom } from './random.js';

export const PATTERNS = [
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [10], [7], [5], [3, 10], [2, 7], [6, 10], [4, 7], [2, 4, 5], [3, 5, 6],
    [3, 6, 10], [2, 4, 7], [8, 9], [1, 2, 4, 7], [1, 3, 6, 10], [2, 4, 5, 8], [3, 5, 6, 9], [1, 5]
];

const maskOfPins = (pins) => pins.reduce((mask, pin) => mask | (1 << (pin - 1)), 0);

// 10 回ぶんの並び（ピンのビット）。同じ形は2回出ない
export function patternMasks(seed, count = 10) {
    const random = createRandom((seed ^ 0x50A7E2B1) >>> 0);
    const masks = PATTERNS.map(maskOfPins);
    for (let i = masks.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [masks[i], masks[j]] = [masks[j], masks[i]];
    }
    return masks.slice(0, count);
}
