/**
 * アーチェリーの CPU：風と落ち方をどこまで読むかと、手元のぶれの大きさで強さを分ける
 */

import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

// wind・drop：読む割合 / spread：ぶれ（的の半径に対する割合）
export const PROFILES = {
    easy: { wind: 0.25, drop: 0.85, spread: 0.32 },
    normal: { wind: 0.7, drop: 0.96, spread: 0.2 },
    strong: { wind: 0.92, drop: 0.99, spread: 0.13 }
};

// 標準正規分布のぶれ（ボックス・ミュラー）
function gauss(random) {
    return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(Math.PI * 2 * random());
}

// drift：風の流れ、drop：落ち、radius：的の半径（盤の px）。戻り値：着く所（的の中心からの差）
export function cpuShot(level, { drift, drop, radius }, random) {
    const p = PROFILES[normalizeLevel(level)];
    const s = p.spread * radius;
    return {
        x: Math.round(drift.x * (1 - p.wind) + gauss(random) * s),
        y: Math.round(drift.y * (1 - p.wind) + drop * (1 - p.drop) + gauss(random) * s)
    };
}
