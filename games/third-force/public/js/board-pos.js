/**
 * 盤面で描く位置（DOM は使わない。対戦の座標は変えない）
 * 兵器は自陣の端より後ろ（x < 0 や x > WIDTH）まで下がることがあり、画面の外になるので、端に寄せて描く
 */

import { WIDTH, OVERLAP } from './arms.js';

// x は描く位置。behind は端より後ろにいる向き（-1 が x の小さい側、1 が大きい側、0 は盤の上）
// 出口をふさぐ近さ（OVERLAP 以内）のうちは 0。印がある兵器は、出口をふさいでいない
export function drawnAt(x) {
    return { x: Math.max(0, Math.min(WIDTH, x)), behind: x < -OVERLAP ? -1 : x > WIDTH + OVERLAP ? 1 : 0 };
}
