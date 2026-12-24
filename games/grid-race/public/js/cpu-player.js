/**
 * CPU とヒント。見えない情報はない
 * 位置と速さの組を幅優先で調べて、ゴールまでの手数の表を作る
 * やさしい：ほとんどでたらめで、ときどき前へ。ふつう：速さ2までで走り、ときどき迷う。つよい：速さを限らず最短を走る
 */

import { ACCELS, moveResult, crossing, traceMove, isRoad } from './rules.js';
import { createRandom } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

export const CPU_STYLES = {
    easy: { sense: 0.08, speed: 1 },
    normal: { speed: 2, blunder: 0.06 },
    strong: { speed: 5 }
};

const tables = new Map();

// 位置と速さ → ゴールまでの手数（行けなければ 255）。速さは縦横とも max まで
export function distanceTable(track, max) {
    const key = `${max}:${track.rows.join('')}`;
    let found = tables.get(key);
    if (found) return found;
    const span = max * 2 + 1;
    const size = track.w * track.h * span * span;
    const index = (x, y, vx, vy) => ((y * track.w + x) * span + vx + max) * span + vy + max;
    const dist = new Uint8Array(size).fill(255);
    const from = Array.from({ length: size }, () => null);
    let now = [];
    for (let y = 0; y < track.h; y++) {
        for (let x = 0; x < track.w; x++) {
            if (!isRoad(track, x, y)) continue;
            for (let vx = -max; vx <= max; vx++) {
                for (let vy = -max; vy <= max; vy++) {
                    const state = index(x, y, vx, vy);
                    for (const [ax, ay] of ACCELS) {
                        const nx = vx + ax;
                        const ny = vy + ay;
                        if (Math.abs(nx) > max || Math.abs(ny) > max) continue;
                        const kind = traceMove(track, x, y, nx, ny);
                        if (kind === 'goal') {
                            if (dist[state] !== 1) {
                                dist[state] = 1;
                                now.push(state);
                            }
                        } else if (kind === 'ok') (from[index(x + nx, y + ny, nx, ny)] ??= []).push(state);
                    }
                }
            }
        }
    }
    for (let d = 2; now.length && d < 255; d++) {
        const next = [];
        for (const state of now) {
            for (const before of from[state] ?? []) {
                if (dist[before] !== 255) continue;
                dist[before] = d;
                next.push(before);
            }
        }
        now = next;
    }
    found = { get: (x, y, vx, vy) => (Math.abs(vx) > max || Math.abs(vy) > max ? 255 : dist[index(x, y, vx, vy)]) };
    tables.set(key, found);
    if (tables.size > 8) tables.delete(tables.keys().next().value);
    return found;
}

// 9通りのうち、いちばんゴールに近い手
function fastest(track, car, others, max) {
    const table = distanceTable(track, max);
    let best = null;
    let bestValue = Infinity;
    for (const [ax, ay] of ACCELS) {
        const r = moveResult(track, car, ax, ay, others);
        let value;
        if (r.kind === 'goal') value = crossing(car.y, r.vy);
        else if (r.kind === 'ok') value = 1 + table.get(r.x, r.y, r.vx, r.vy) + r.y / 1000;
        else value = 1000 + r.rest;
        if (value < bestValue) {
            bestValue = value;
            best = { type: 'move', ax, ay };
        }
    }
    return best;
}

export function chooseCommand(track, car, others, level, seed = 0) {
    const style = CPU_STYLES[normalizeLevel(level)];
    const random = createRandom(seed);
    const any = () => {
        const [ax, ay] = ACCELS[Math.floor(random() * ACCELS.length)];
        return { type: 'move', ax, ay };
    };
    if (style.sense !== undefined) return random() < style.sense ? fastest(track, car, others, style.speed) : any();
    if (style.blunder && random() < style.blunder) return any();
    return fastest(track, car, others, style.speed);
}

const seedOf = (game) => (game.ply + 1) * 2654435761 + game.current * 97 + game.cars[game.current].y * 31 + game.cars[game.current].x;

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current].isCPU;

export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    return game.applyCommand(seat, chooseCommand(game.track, game.cars[seat], game.othersOf(seat), game.players[seat].cpuLevel, seedOf(game)));
}

export function suggest(game, seat) {
    if (game.isOver() || seat !== game.current) return null;
    return chooseCommand(game.track, game.cars[seat], game.othersOf(seat), 'strong', seedOf(game));
}
