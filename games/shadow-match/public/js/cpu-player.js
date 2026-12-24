/**
 * CPU：問題ごとに、選ぶまでの時間と、当たるかどうかを seed から決める（影は見ない）
 */

import { CPU_LEVELS } from './cpu-levels.js';
import { createRandom, hashSeed } from './random.js';

const FPS = 60;
// seconds：選ぶまでの秒の下限と幅 / accuracy：当てる割合
export const CPU_RULES = {
    easy: { seconds: [6, 6], accuracy: 0.55 },
    normal: { seconds: [4, 4], accuracy: 0.75 },
    strong: { seconds: [2.5, 2.5], accuracy: 0.92 }
};
export const CPU_CHOICES = ['none', ...CPU_LEVELS];

export const normalizeCpu = (value) => (CPU_CHOICES.includes(value) ? value : 'none');

export function cpuAnswer(seed, index, level) {
    const rule = CPU_RULES[level] ?? CPU_RULES.normal;
    const random = createRandom(hashSeed(`cpu:${seed}:${index}`));
    const frames = Math.round((rule.seconds[0] + random() * rule.seconds[1]) * FPS);
    return { frames, right: random() < rule.accuracy };
}
