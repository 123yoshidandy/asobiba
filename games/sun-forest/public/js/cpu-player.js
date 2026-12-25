/**
 * CPU の手（DOM に依存しない）。盤は全員に見えている
 * - 局面に点を付けて、いちばん上がる操作を選ぶ。上がる操作がなければ番を終える
 * - やさしい：でたらめに選ぶ。ふつう：1手先まで・少し迷う。つよい：2手の組（仕入れて育てる、など）まで読み、相手の光を邪魔する
 */
import Game, { ROUNDS, COMMAND_FIELDS } from './game.js';
import { incomeOf, leafOf } from './board.js';
import { createRandom, randomInt } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const normalizeLevel = createNormalizeLevel();

export const PROFILES = {
    easy: { depth: 0 },
    normal: { depth: 1, noise: 1.2, rival: 0, center: 0 },
    strong: { depth: 2, noise: 0, rival: 0.3, center: 0.45, width: 8 }
};

export function cpuSeat(game) {
    if (game.isOver()) return null;
    return game.players[game.current].isCPU ? game.current : null;
}
export const isCpuTurn = (game) => cpuSeat(game) !== null;

function cpuRandom(game, seat) {
    let h = Math.imul((game.seed ^ 0x9E3779B9) >>> 0 ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// 局面の良さ（seat から見て、点に近い数）
function evaluate(state, seat, profile) {
    const me = state.seats[seat];
    const left = ROUNDS - state.round - 1;
    const later = Math.min(1, left / 7);
    let v = me.points + me.light / 3.2;
    const count = [0, 0, 0, 0];
    state.trees.forEach((t, cell) => {
        if (t?.seat !== seat) return;
        count[t.size]++;
        v += ([1.2, 2.8, 5.4, 8.6][t.size] + profile.center * leafOf(cell) * (t.size + 1)) * later;
    });
    // 同じ大きさの木ばかりだと、光が増えにくい
    v -= Math.max(0, count[0] - 2) * later + Math.max(0, count[1] + count[2] + count[3] - 7) * 1.5 * later;
    // これから受ける光
    const n = state.seats.length;
    for (let k = 1; k <= Math.min(6, left); k++) {
        const light = incomeOf(state.trees, (state.round + k) % 6, n);
        const others = light.reduce((a, b) => a + b, 0) - light[seat];
        v += (light[seat] - profile.rival * others / (n - 1)) * (0.34 - k * 0.02);
    }
    // 手元の駒は、育てる相手があるときに役に立つ
    for (let size = 1; size <= 3; size++) v += Math.min(me.avail[size], count[size - 1]) * 1.3 * later;
    v += Math.min(me.avail[0], 1) * 0.6 * later;
    return v;
}

// 操作を試した状態（もとの game は変えない）
function after(game, seat, action) {
    const trial = Object.create(Game.prototype);
    Object.assign(trial, { players: game.players, seed: game.seed, state: structuredClone(game.state), commands: [], events: [], eventSeq: 0, lastError: null });
    trial.applyCommand(seat, action);
    return trial;
}

// 似た種まきは、良い場所だけを残す（読みが重くならないように）
function candidates(game) {
    const all = game.legalActions().filter(a => a.type !== 'pass');
    const seeds = new Map();
    for (const a of all) if (a.type === 'seed' && !seeds.has(a.to)) seeds.set(a.to, a);
    return [...all.filter(a => a.type !== 'seed'), ...seeds.values()];
}

export function search(game, seat, profile) {
    const base = evaluate(game.state, seat, profile);
    const scored = candidates(game).map(action => {
        const next = after(game, seat, action);
        return { action, next, value: evaluate(next.state, seat, profile) - base };
    });
    if (profile.depth > 1) {
        scored.sort((a, b) => b.value - a.value);
        for (const first of scored.slice(0, profile.width)) {
            for (const action of candidates(first.next)) {
                const value = evaluate(after(first.next, seat, action).state, seat, profile) - base;
                // 2手でやっと良くなる組は、少し割り引く
                if (value * 0.9 > first.value) first.value = value * 0.9;
            }
        }
    }
    return scored;
}

const pick = (action) => Object.fromEntries(['type', ...COMMAND_FIELDS[action.type]].map(k => [k, action[k]]));

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    if (!game.actors().includes(seat)) return null;
    const random = cpuRandom(game, seat);
    const legal = game.legalActions();
    if (game.state.phase === 'setup') {
        if (!profile.depth) return pick(legal[randomInt(random, legal.length)]);
        // 外周で、光を受けやすい所へ
        let best = null;
        for (const action of legal) {
            const next = after(game, seat, action);
            let value = random() * (profile.noise ?? 0) * 0.3;
            for (let sun = 0; sun < 6; sun++) value += incomeOf(next.state.trees, sun, game.players.length)[seat];
            if (!best || value > best.value) best = { action, value };
        }
        return pick(best.action);
    }
    if (!profile.depth) {
        // すぐ番を終えがちで、光を余らせる
        const rest = legal.filter(a => a.type !== 'pass');
        const pool = rest.length && random() < 0.65 ? rest : [{ type: 'pass' }];
        return pick(pool[randomInt(random, pool.length)]);
    }
    let best = { action: { type: 'pass' }, value: 0.05 };
    for (const c of search(game, seat, profile)) {
        const value = c.value + (profile.noise ? (random() - 0.5) * profile.noise : 0);
        if (value > best.value) best = { action: c.action, value };
    }
    return pick(best.action);
}

export function runCpuStep(game, profile = PROFILES.normal, seat = cpuSeat(game)) {
    if (seat === null || game.isOver() || !game.actors().includes(seat)) return false;
    return game.applyCommand(seat, chooseCpuCommand(game, seat, profile));
}

export function suggest(game, seat) {
    return game.isOver() ? null : chooseCpuCommand(game, seat, PROFILES.strong);
}
