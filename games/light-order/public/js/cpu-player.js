/**
 * CPU の番の打ち方（DOM に触れない）。順番を覚え違える割合で、強さを変える
 * 使うのは、画面で見えている順番だけ。乱数は、seed と手番の数から作る（ルールの乱数は使わない）
 */

import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const normalizeLevel = createNormalizeLevel();
// forget：1つ押すごとに覚え違える割合（はじめの3つは間違えない）
export const CPU_STYLES = { easy: { forget: 0.14 }, normal: { forget: 0.06 }, strong: { forget: 0.02 } };
export const SAFE_LENGTH = 3;

// expected：押すべき順。戻り値：{ taps, miss }。miss なら、taps の最後が間違い
export function planCpu({ seed, turns, level, panels }, expected) {
    const rand = createRandom((seed ^ Math.imul(turns + 1, 0x9e3779b1)) >>> 0);
    const { forget } = CPU_STYLES[normalizeLevel(level)];
    const taps = [];
    for (let i = 0; i < expected.length; i++) {
        if (i >= SAFE_LENGTH && rand() < forget) {
            taps.push((expected[i] + 1 + Math.floor(rand() * (panels - 1))) % panels);
            return { taps, miss: true };
        }
        taps.push(expected[i]);
    }
    return { taps: [...taps, Math.floor(rand() * panels)], miss: false };
}
