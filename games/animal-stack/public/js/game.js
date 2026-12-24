/**
 * 動物の積み上げのルール（DOM に触れない）
 *
 * 操作は applyCommand に通す：{ type: 'drop', x（左右の位置の整数）, r（向き 0〜23） }
 * 落としたあとは step を moving が false になるまで呼ぶ（settle がまとめて進める）
 * 静まったら速さと撃力を捨てるので、局面は位置と向きだけで決まる。次に来る動物はシードで決まる
 */

import { createRandom } from './random.js';
import { createBody, DT, ORIENTATIONS, stepWorld } from './physics.js';
import { ANIMALS, PLATFORM } from './animals.js';

export const MAX_X = 150;
export const DROP_GAP = 26;         // 塔の上から、落とす高さ
export const FALL_Y = -45;          // 重心がここより下がったら、台から落ちた
const QUIET_SPEED = 3;
const QUIET_SPIN = 0.06;
const QUIET_STEPS = 45;
export const MAX_STEPS = 1800;      // ここまで静まらなければ、そこで止める（15 秒）

// n 匹目（0 から）の動物の番号。同じ動物は続けて出さない
export function animalAt(seed, n) {
    const random = createRandom((seed ^ 0x5a17) >>> 0);
    let last = -1;
    for (let i = 0; i <= n; i++) {
        let next = Math.floor(random() * (last < 0 ? ANIMALS.length : ANIMALS.length - 1));
        if (last >= 0 && next >= last) next++;
        last = next;
    }
    return last;
}

export const createGround = () => createBody(PLATFORM, ...PLATFORM.offset, 0, true);

// mode：'solo'（ひとりで）・'cpu'（CPU と交代）・'two'（2人で交代）
export function createGame({ mode = 'solo', level = 'normal', seed = 1 } = {}) {
    return {
        mode: mode === 'cpu' || mode === 'two' ? mode : 'solo',
        level, seed: seed >>> 0,
        ground: createGround(),
        bodies: [], kinds: [], cache: new Map(),
        turn: 0, moving: false, quiet: 0, steps: 0,
        height: 0, over: null, log: []
    };
}

export function towerTop(game) {
    let top = 0;
    for (const body of game.bodies) for (const part of body.world) if (part.maxY > top) top = part.maxY;
    return top;
}

export const nextAnimal = (game, ahead = 0) => animalAt(game.seed, game.log.length + ahead);

// 落とす前の置き場所（画面の影と、落とすときの位置が同じになる）
export function holdBody(game, x, r) {
    const shape = ANIMALS[nextAnimal(game)].shape;
    const body = createBody(shape, x, 0, r);
    const low = Math.min(...body.world.map(p => p.minY));
    return createBody(shape, x, towerTop(game) + DROP_GAP - low, r);
}

export function applyCommand(game, command) {
    if (game.over || game.moving || command?.type !== 'drop') return false;
    const { x, r } = command;
    if (!Number.isInteger(x) || Math.abs(x) > MAX_X || !ORIENTATIONS[r]) return false;
    game.kinds.push(nextAnimal(game));
    game.bodies.push(holdBody(game, x, r));
    game.log.push({ type: 'drop', x, r });
    game.cache.clear();
    game.moving = true;
    game.quiet = 0;
    game.steps = 0;
    return true;
}

function finish(game) {
    game.moving = false;
    game.cache.clear();
    for (const b of game.bodies) b.vx = b.vy = b.w = 0;
}

// 1刻み進める。まだ動いていれば true
export function step(game) {
    if (!game.moving) return false;
    stepWorld(game.ground, game.bodies, game.cache);
    game.steps++;
    if (game.bodies.some(b => b.y < FALL_Y)) {
        finish(game);
        game.over = { loser: game.turn };
        return false;
    }
    const quiet = game.bodies.every(b => b.vx * b.vx + b.vy * b.vy < QUIET_SPEED * QUIET_SPEED && Math.abs(b.w) < QUIET_SPIN);
    game.quiet = quiet ? game.quiet + 1 : 0;
    if (game.quiet >= QUIET_STEPS || game.steps >= MAX_STEPS) {
        finish(game);
        game.height = Math.max(game.height, towerTop(game));
        if (game.mode !== 'solo') game.turn ^= 1;
        return false;
    }
    return true;
}

export function settle(game) {
    while (step(game)) { /* 静まるまで */ }
    return game;
}

// 台に残っている数
export const stacked = (game) => game.bodies.length - (game.over ? 1 : 0);

export function replay({ mode, level, seed, log }) {
    const game = createGame({ mode, level, seed });
    for (const command of log) {
        if (!applyCommand(game, command)) throw new Error('当てられない操作があります');
        settle(game);
    }
    return game;
}

export const persist = (game) => ({ mode: game.mode, level: game.level, seed: game.seed, log: game.log });

export { DT };
