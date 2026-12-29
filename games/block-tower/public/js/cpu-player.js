/**
 * CPU とヒント。見えている塔だけで考える（手元のぶれや、次に載る積み木のずれは見ない）
 * - やさしい・ふつう・ヒント：ぶれなしとした余裕で決める
 * - つよい：ぶれ（0.7〜1.3倍。どれも同じ見込み）と載せるずれをいくつかに分けて、倒れる見込みと、次の人が倒す見込みを調べて選ぶ（回数で決まる。乱数は使わない）
 * CPU の迷いは、シード・手数・席から作った別の乱数で決める（ゲームの乱数は使わない）
 */

import { createRandom } from './random.js';
import { CPU_LEVEL_LABELS, createNormalizeLevel } from './cpu-levels.js';
import { SPEEDS, PLACE_SWAY, margin, pullable, freeSlots, withPull, withPlace, dragOf, swayOf, shiftOf } from './tower.js';

export const LEVELS = CPU_LEVEL_LABELS;
export const PROFILES = {
    easy: { id: 'easy' },
    normal: { id: 'normal' },
    // search：倒れる見込みを調べる量。調べる積み木の数・1つの抜き方で試すぶれの数・次の人の見込みを調べるぶれの数
    strong: { id: 'strong', search: { options: 30, hands: 5, replies: 8 } },
    hint: { id: 'strong' } // ヒントの決め方（確率を調べない。選べる強さではない）
};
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

// ---- つよい：手元のぶれ（0.7〜1.3倍。どれも同じ見込み）で倒れる見込みを調べる ----

// n 個に分けたときの、それぞれの真ん中のぶれ
const factors = (n) => Array.from({ length: n }, (_, i) => 0.7 + 0.6 * (i + 0.5) / n);
// 載せる積み木のずれ（-4〜4）の代表
const OFFS = [-3, 0, 3];
// 次の人の余裕を削る副点の重み
const PUSH = 0.003;

// 抜いたあとに塔が立っている見込み
function pullChance(tower, { layer, slot, speed, dir }, hands) {
    const grip = tower[layer].b[slot].grip;
    const stands = (f) => margin(tower, { layer, slot, ...shiftOf(layer, dir, dragOf(grip, speed, f)), sway: swayOf(grip, speed, f) }) >= 0;
    if (stands(1.3)) return 1;
    if (!stands(0.7)) return 0;
    return hands.filter(stands).length / hands.length;
}

// 次の人の、いちばん立ちやすい抜き方の見込み
function replyChance(tower, hands) {
    let best = 0;
    for (const { layer, slot } of pullable(tower)) {
        const grip = tower[layer].b[slot].grip;
        for (const speed of SPEEDS) {
            for (const dir of grip === 0 ? [1] : [1, -1]) {
                const chance = pullChance(tower, { layer, slot, speed, dir }, hands);
                if (chance === 1) return 1;
                if (chance > best) best = chance;
            }
        }
    }
    return best;
}

// いちばんよい載せ方：立っている見込み ×（次の人が倒せば負けずに済む。倒さなければ、人数ぶんの1の割合で、のちに自分が倒す）
// 見込みが同じなら、次の人の余裕が小さくなる方を少しだけ選ぶ
function searchPlace(tower, block, players, replies) {
    let best = null;
    for (const slot of freeSlots(tower)) {
        const places = OFFS.map(off => withPlace(tower, slot, { off, grip: block.grip }));
        const standing = places.filter(next => margin(next, { sway: PLACE_SWAY, swayTo: next.length }) >= 0).length / OFFS.length;
        const value = standing > 0 ? standing * (1 - replyChance(places[1], replies) / players) - PUSH * Math.max(-30, Math.min(30, replyMargin(places[1]))) : 0;
        if (!best || value > best.value) best = { slot, value };
    }
    return best;
}

function searchPull(game, search) {
    const hands = factors(search.hands);
    const replies = factors(search.replies);
    const fine = factors(search.replies * 2);
    const options = pulls(game.tower, SPEEDS, [1, -1]);
    options.forEach(o => { o.chance = pullChance(game.tower, o.command, fine); });
    options.sort((a, b) => b.chance - a.chance || b.safe - a.safe);
    let best = null;
    // 同じ積み木は、見込みの高い2つまで調べる
    const used = new Map();
    for (const o of options) {
        const { layer, slot, speed, dir } = o.command;
        const key = layer * 3 + slot;
        if ((used.get(key) ?? 0) >= 2) continue;
        used.set(key, (used.get(key) ?? 0) + 1);
        if (used.size > search.options || (best && o.chance <= best.value)) break;
        const block = game.tower[layer].b[slot];
        let value = 0;
        for (const f of hands) {
            const shift = shiftOf(layer, dir, dragOf(block.grip, speed, f));
            if (margin(game.tower, { layer, slot, ...shift, sway: swayOf(block.grip, speed, f) }) < 0) continue;
            value += searchPlace(withPull(game.tower, { layer, slot, ...shift }), block, game.players.length, replies).value;
        }
        value /= hands.length;
        if (!best || value > best.value) best = { value, command: o.command };
    }
    return best ? best.command : options[0].command;
}

export function chooseCommand(game, seat, profile) {
    const rand = cpuRandom(game, seat);
    const { search } = profile;
    if (game.phase === 'place') {
        if (profile.id === 'easy') return { type: 'place', slot: pickRandom(freeSlots(game.tower), rand) };
        if (search) return { type: 'place', slot: searchPlace(game.tower, game.held, game.players.length, factors(search.replies)).slot };
        return { type: 'place', slot: bestPlace(game.tower, game.held).slot };
    }
    if (profile.id === 'easy') {
        const list = pulls(game.tower, [1, 2, 3, 4, 5], [1, -1]);
        // たいていは、明らかに倒れる抜き方だけは避ける
        const ok = list.filter(o => o.safe >= 0);
        return pickRandom(ok.length && rand() < 0.85 ? ok : list, rand).command;
    }
    if (search) return searchPull(game, search);
    return profile.id === 'strong' ? strongPull(game, rand) : normalPull(game, rand);
}

// ヒント：自分の番でなければ null。強さは固定
export function suggest(game, seat) {
    if (game.actors()[0] !== seat) return null;
    return chooseCommand(game, seat, PROFILES.hint);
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
