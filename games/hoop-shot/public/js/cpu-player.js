/**
 * シュート練習の CPU。場所から決まる理想の投げ方に、強さごとのずれを足す（人のような寄せはしない）
 * 迷いは state.cpuRng で決める
 */

import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';
import { cpuRandom, idealPower, SPEED } from './game.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

// speed：速さのずれ（m/s） / aim：向きのずれ（ラジアン）
export const PROFILES = {
    easy: { speed: 0.5, aim: 0.06 },
    normal: { speed: 0.24, aim: 0.03 },
    strong: { speed: 0.14, aim: 0.018 }
};

const spread = (state) => (cpuRandom(state) + cpuRandom(state) + cpuRandom(state) - 1.5) * 2;

export function cpuShot(state, level = state.level) {
    const p = PROFILES[level];
    return { power: idealPower(state.shot) + spread(state) * p.speed / SPEED.range, aim: spread(state) * p.aim };
}
