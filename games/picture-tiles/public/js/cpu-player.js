/**
 * CPU とヒント。その席のビューだけから決める（ほかの人の手札と山の並びは見ない）
 */

import { CPU_LEVEL_LABELS, createNormalizeLevel } from './cpu-levels.js';
import { createRandom, hashSeed } from './random.js';
import { createGameView } from './game-view.js';
import { TARGETS, COPIES, kindOf, isStar, countKinds, yakuOf } from './game.js';

export const LEVELS = CPU_LEVEL_LABELS;
export const normalizeLevel = createNormalizeLevel();

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

const NEEDS = TARGETS.map(target => {
    const need = Array(9).fill(0);
    target.forEach(k => { need[k] += 3; });
    return need;
});
const POINTS = TARGETS.map(t => yakuOf(t).reduce((sum, y) => sum + y.points, 0));

// 見えていない枚数
function unseenCounts(view) {
    const left = Array(9).fill(COPIES);
    [...view.hand, ...view.rivers.flat()].forEach(t => { left[kindOf(t)]--; });
    return left;
}

// ふつう：あと何枚でそろうかが少ないほど良い。同じなら、そろえ方が多いほど良い
function plainValue(tiles) {
    const counts = countKinds(tiles);
    let least = 99;
    let ways = 0;
    for (const need of NEEDS) {
        let missing = 0;
        for (let k = 0; k < 9; k++) if (need[k] > counts[k]) missing += need[k] - counts[k];
        if (missing < least) { least = missing; ways = 1; } else if (missing === least) ways++;
    }
    return -least * 1000 + ways;
}

// つよい：残っている枚数から集まりやすさを見積もり、点の高い形も狙う
function strongValue(tiles, left) {
    const counts = countKinds(tiles);
    const total = left.reduce((a, b) => a + b, 0);
    let sum = 0;
    for (let i = 0; i < NEEDS.length; i++) {
        const need = NEEDS[i];
        let chance = 1;
        for (let k = 0; k < 9 && chance; k++) {
            for (let j = 0; j < need[k] - counts[k]; j++) chance *= Math.max(0, left[k] - j) / total * 3.2;
        }
        sum += chance * (POINTS[i] + 60);
    }
    return sum;
}

const without = (hand, tile) => {
    const rest = [...hand];
    rest.splice(rest.indexOf(tile), 1);
    return rest;
};

function chooseDiscard(view, level, random) {
    const tiles = [...new Set(view.hand)];
    const anyOf = () => tiles[Math.floor(random() * tiles.length)];
    if (level === 'easy' || (level === 'normal' && random() < 0.2)) return anyOf();
    const left = unseenCounts(view);
    const scored = tiles.map(tile => {
        const rest = without(view.hand, tile);
        // キラキラは点になるので、同じなら残す
        const keep = isStar(tile) ? 0.985 : 1;
        if (level === 'normal') return { tile, value: plainValue(rest) - (1 - keep) * 100 };
        // ほかの人の捨て牌にない絵は、少しだけ捨てにくくする
        const safety = 1 + 0.01 * view.rivers.flat().filter(t => kindOf(t) === kindOf(tile)).length;
        return { tile, value: strongValue(rest, left) * keep * safety };
    });
    return scored.reduce((a, b) => (b.value > a.value ? b : a)).tile;
}

export function decide(view, level, random) {
    if (view.phase === 'show') return { type: 'next' };
    if (view.phase === 'claim') return { type: 'ron' };
    if (view.canTsumo) return { type: 'tsumo' };
    return { type: 'discard', tile: chooseDiscard(view, level, random) };
}

const cpuRandom = (game, seat) => createRandom(hashSeed(`${game.options.seed}:${seat}:${game.commands.length}`));

export function chooseCpuCommand(game, seat, level) {
    return decide(createGameView(game, seat), normalizeLevel(level), cpuRandom(game, seat));
}

export function runCpuStep(game, seat, level) {
    if (game.applyCommand(seat, chooseCpuCommand(game, seat, level))) return true;
    return [{ type: 'next' }, { type: 'pass' }, { type: 'discard', tile: game.hands[seat].at(-1) }].some(c => game.applyCommand(seat, c));
}

export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, 'strong');
}

