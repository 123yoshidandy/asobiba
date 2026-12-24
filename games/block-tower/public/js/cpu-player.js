/**
 * CPU とヒント。見えている塔だけで考える（手元のぶれは見ない。ぶれなしの見積もりを使う）
 * CPU の迷いは、シード・手数・席から作った別の乱数で決める（ゲームの乱数は使わない）
 */

import { createRandom } from './random.js';
import { CPU_LEVEL_LABELS, createNormalizeLevel } from './cpu-levels.js';
import { SPEEDS, PLACE_SWAY, margin, pullable, freeSlots, withPull, withPlace, dragOf, swayOf, shiftOf } from './tower.js';

export const LEVELS = CPU_LEVEL_LABELS;
export const PROFILES = { easy: { id: 'easy' }, normal: { id: 'normal' }, strong: { id: 'strong' } };
export const normalizeLevel = createNormalizeLevel();

const cpuRandom = (game, seat) => createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 0x9e3779b1) ^ (seat << 7)) >>> 0);

export const cpuActors = (game) => game.actors().filter(s => game.players[s].isCPU);

// 抜き方の一覧と、ぶれがないとしたときの余裕
function pulls(tower, speeds, dirs) {
    const list = [];
    for (const { layer, slot } of pullable(tower)) {
        const grip = tower[layer].b[slot].grip;
        for (const speed of speeds) {
            for (const dir of grip === 0 ? [1] : dirs) {
                const shift = shiftOf(layer, dir, dragOf(grip, speed));
                const safe = margin(tower, { layer, slot, ...shift, sway: swayOf(grip, speed) });
                list.push({ command: { type: 'pull', layer, slot, speed, dir }, safe, shift });
            }
        }
    }
    return list;
}

// 載せ方：いちばん余裕が残るところ
function bestPlace(tower, block) {
    let best = null;
    for (const slot of freeSlots(tower)) {
        const next = withPlace(tower, slot, { off: 0, grip: block.grip });
        const safe = margin(next, { sway: PLACE_SWAY, swayTo: next.length });
        if (!best || safe > best.safe) best = { slot, safe, tower: next };
    }
    return best;
}

// 次の人の、いちばん楽な手の余裕
function replyMargin(tower) {
    let best = -200;
    for (const option of pulls(tower, [1, 2, 3], [1, -1])) if (option.safe > best) best = option.safe;
    return best;
}

function pickRandom(list, rand) {
    return list[Math.floor(rand() * list.length)];
}

function normalPull(game, rand) {
    // 速さは真ん中で決め打ち。向きは気にせず、見積もりもぶれる
    const list = pulls(game.tower, [3], [rand() < 0.5 ? 1 : -1]);
    list.forEach(o => { o.score = o.safe + rand() * 30; });
    return list.reduce((a, b) => (b.score > a.score ? b : a)).command;
}

function strongPull(game, rand) {
    const list = pulls(game.tower, SPEEDS, [1, -1]);
    // 同じ積み木は、いちばん安全な引き方だけを残す
    const byBlock = new Map();
    for (const o of list) {
        const key = o.command.layer * 3 + o.command.slot;
        if (!byBlock.has(key) || byBlock.get(key).safe < o.safe) byBlock.set(key, o);
    }
    const options = [...byBlock.values()].sort((a, b) => b.safe - a.safe);
    // ぶれを見込んで安全な手の中から、次の人がいちばん困るものを選ぶ
    const enough = options.filter(o => o.safe >= 14);
    if (enough.length === 0) return options[0].command;
    let best = null;
    for (const o of enough.slice(0, 16)) {
        const { layer, slot } = o.command;
        const after = withPull(game.tower, { layer, slot, ...o.shift });
        const placed = bestPlace(after, game.tower[layer].b[slot]);
        if (placed.safe < 4) continue;
        const score = Math.min(o.safe, 30) - replyMargin(placed.tower) + rand();
        if (!best || score > best.score) best = { score, command: o.command };
    }
    return best ? best.command : options[0].command;
}

export function chooseCommand(game, seat, profile) {
    const rand = cpuRandom(game, seat);
    if (game.phase === 'place') {
        if (profile.id === 'easy') return { type: 'place', slot: pickRandom(freeSlots(game.tower), rand) };
        return { type: 'place', slot: bestPlace(game.tower, game.held).slot };
    }
    if (profile.id === 'easy') {
        const list = pulls(game.tower, [1, 2, 3, 4, 5], [1, -1]);
        // たいていは、明らかに倒れる抜き方だけは避ける
        const ok = list.filter(o => o.safe >= 0);
        return pickRandom(ok.length && rand() < 0.85 ? ok : list, rand).command;
    }
    return profile.id === 'strong' ? strongPull(game, rand) : normalPull(game, rand);
}

// ヒント：自分の番でなければ null。強さは固定
export function suggest(game, seat) {
    if (game.actors()[0] !== seat) return null;
    return chooseCommand(game, seat, PROFILES.strong);
}

export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (seat === undefined) return false;
    if (game.applyCommand(seat, chooseCommand(game, seat, profile))) return true;
    // 断られたら、必ず進む手を打つ
    const fallback = game.phase === 'place'
        ? { type: 'place', slot: freeSlots(game.tower)[0] }
        : { type: 'pull', speed: 3, dir: 1, ...pullable(game.tower)[0] };
    return game.applyCommand(seat, fallback);
}
