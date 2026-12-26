/**
 * 盤の大きさとマスの番号（game.js と cpu-player.js の両方が使う）
 */

import { nextRandom } from './random.js';

export const SIZE = 64;
export const CELLS = SIZE * SIZE;
export const DIRS = [null, [0, -1], [1, 0], [0, 1], [-1, 0]];

export const cellOf = (x, y) => y * SIZE + x;
export const xOf = (cell) => cell % SIZE;
export const yOf = (cell) => Math.floor(cell / SIZE);
export const inside = (x, y) => x >= 0 && x < SIZE && y >= 0 && y < SIZE;
export const opposite = (dir) => ((dir + 1) % 4) + 1;

// 盤の状態が持つ乱数を1つ進める
export function random(state) {
    const { value, state: next } = nextRandom(state.rng);
    state.rng = next;
    return value;
}
