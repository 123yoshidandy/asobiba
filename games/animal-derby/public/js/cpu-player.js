/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（次のダイスや、ほかの人の最後の賭けはのぞかない）
 * - ゲームの乱数は使わない。判断の揺れと試し走りには、シードと手数と席から作った別の乱数を使う
 * - strong（つよい）：残りのダイスを決まった回数だけ試し走りして、1位・2位・最下位の割合と板が踏まれる回数を数え、
 *   期待できるコインが一番多い手を選ぶ
 * - normal（ふつう）：今の順位を見て、高い札があれば先頭の頭の札を取り、そうでなければダイスを引く。ときどき賭けや板
 * - easy（やさしい）：ほとんどは、打てる手からでたらめに選ぶ
 * - random（強さを測る比較用。画面では選べない）：でたらめ
 */

import { ANIMALS, DIE_MAX, FINAL_PAYOUTS, TILE_VALUES, emptyTrack, moveAnimal, ranking, isFinished } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { kind: 'normal', sensible: 0.2 },
    normal: { kind: 'normal' },
    strong: { kind: 'strong', legRuns: 300, raceRuns: 200 },
    random: { kind: 'random' }
};

export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const normalizeLevel = createNormalizeLevel();

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// ビューから打てる手の一覧
export function legalCommands(view) {
    const me = view.players[view.you];
    const list = [{ type: 'roll' }];
    ANIMALS.forEach((_, animal) => {
        if (view.taken[animal] < TILE_VALUES.length) list.push({ type: 'bet', animal });
        if (!view.myFinals.some(f => f.animal === animal)) {
            list.push({ type: 'final', animal, kind: 'win' }, { type: 'final', animal, kind: 'lose' });
        }
    });
    (view.options?.spaces ?? []).forEach(space => [1, -1].forEach(side => {
        const trap = view.traps[space];
        if (!(trap && trap.owner === me.id && trap.side === side)) list.push({ type: 'trap', space, side });
    }));
    return list;
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    const random = cpuRandom(game, seat);
    if (profile.kind === 'random' || (profile.sensible !== undefined && random() >= profile.sensible)) return randomCommand(view, random);
    return profile.kind === 'strong' ? decideStrong(view, random, profile) : decideNormal(view, random);
}

// でたらめ：半分はダイス、残りは打てる手のどれか
function randomCommand(view, random) {
    const list = legalCommands(view);
    return random() < 0.4 ? list[0] : list[Math.floor(random() * list.length)];
}

export function decideNormal(view, random) {
    const order = ranking(view.track);
    const leader = order[0];
    const lead = view.track.findIndex(s => s.includes(leader));
    const tile = TILE_VALUES[view.taken[leader]];
    const left = ANIMALS.length - view.rolled.length;
    if (lead >= 11 && random() < 0.25) {
        const kind = random() < 0.65 ? 'win' : 'lose';
        const animal = kind === 'win' ? leader : order.at(-1);
        if (!view.myFinals.some(f => f.animal === animal)) return { type: 'final', animal, kind };
    }
    if (tile >= 3 && left <= 4 && random() < 0.6) return { type: 'bet', animal: leader };
    if (random() < 0.08) {
        const spaces = (view.options?.spaces ?? []).filter(s => !view.traps[s]);
        if (spaces.length > 0) return { type: 'trap', space: spaces[Math.floor(random() * spaces.length)], side: random() < 0.5 ? 1 : -1 };
    }
    return { type: 'roll' };
}

const copyTrack = (track) => { const t = emptyTrack(); track.forEach((stack, i) => t[i].push(...stack)); return t; };

// 区間の終わりまで（race なら、ゴールまで）を1回試し走りする。landed には、踏まれたマスを数える
function simulate(view, random, traps, race, landed) {
    const track = copyTrack(view.track);
    let waiting = ANIMALS.map((_, i) => i).filter(i => !view.rolled.some(r => r.animal === i));
    let current = traps;
    for (let step = 0; step < 200; step++) {
        const animal = waiting.splice(Math.floor(random() * waiting.length), 1)[0];
        const move = moveAnimal(track, current, animal, 1 + Math.floor(random() * DIE_MAX));
        if (landed) landed[move.landed] = (landed[move.landed] ?? 0) + 1;
        if (isFinished(track)) break;
        if (waiting.length === 0) {
            if (!race) break;
            waiting = ANIMALS.map((_, i) => i);
            current = {};
        }
    }
    return ranking(track);
}

export function odds(view, random, profile = PROFILES.strong) {
    const first = ANIMALS.map(() => 0);
    const second = ANIMALS.map(() => 0);
    const win = ANIMALS.map(() => 0);
    const lose = ANIMALS.map(() => 0);
    const landed = {};
    for (let i = 0; i < profile.legRuns; i++) {
        const order = simulate(view, random, view.traps, false, landed);
        first[order[0]] += 1 / profile.legRuns;
        second[order[1]] += 1 / profile.legRuns;
    }
    for (let i = 0; i < profile.raceRuns; i++) {
        const order = simulate(view, random, view.traps, true);
        win[order[0]] += 1 / profile.raceRuns;
        lose[order.at(-1)] += 1 / profile.raceRuns;
    }
    Object.keys(landed).forEach(space => { landed[space] /= profile.legRuns; });
    return { first, second, win, lose, landed };
}

export function decideStrong(view, random, profile = PROFILES.strong) {
    const o = odds(view, random, profile);
    const me = view.players[view.you];
    let best = { value: 1, command: { type: 'roll' } }; // ダイスは確実に1コイン
    const offer = (value, command) => { if (value > best.value) best = { value, command }; };
    ANIMALS.forEach((_, animal) => {
        const tile = TILE_VALUES[view.taken[animal]];
        if (tile !== undefined) offer(tile * o.first[animal] + o.second[animal] - (1 - o.first[animal] - o.second[animal]), { type: 'bet', animal });
        if (view.myFinals.some(f => f.animal === animal)) return;
        ['win', 'lose'].forEach(kind => {
            const p = o[kind][animal];
            // 当たる順番は、先に置いた人の数の一部が当てている、とみなす
            const payout = FINAL_PAYOUTS[Math.min(5, Math.floor(view.finals[kind].length * p))];
            // 早い決め打ちは避ける（当たる見込みが高いときだけ）
            if (p >= 0.55) offer(p * payout - (1 - p) - 0.6, { type: 'final', animal, kind });
        });
    });
    const mine = Object.entries(view.traps).find(([, t]) => t.owner === me.id);
    if (!mine) {
        (view.options?.spaces ?? []).forEach(space => {
            const hits = o.landed[space] ?? 0;
            offer(hits, { type: 'trap', space, side: 1 });
        });
    }
    return best.command;
}

// seat の CPU に1手打たせる。決めた手が断られたら、ダイスを引く
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    return game.applyCommand(seat, { type: 'roll' });
}

// ヒント：つよいと同じ判断を返す（その席から見える情報だけで決める。状態は変えない）
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
