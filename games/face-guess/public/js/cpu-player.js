/**
 * CPU とヒント。使うのは、顔の一覧と、自分がした質問の答え（公開の情報）だけ。相手の顔は見ない
 */

import { candidatesOf } from './game.js';
import { QUESTIONS, hasFeature } from './faces.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const normalizeLevel = createNormalizeLevel();
export const CPU_OPTIONS = [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }];

// best：残りを半分に分ける質問を選ぶ割合。wild：分けられるかを考えずに聞く割合。gamble：残りがこの数以下なら言い当てる
export const PROFILES = {
    easy: { best: 0, wild: 0.6, gamble: 1, rush: 0.2 },
    normal: { best: 0.3, wild: 0, gamble: 2, rush: 0 },
    strong: { best: 1, wild: 0, gamble: 2, rush: 0 }
};

const pickOne = (list, random) => list[Math.floor(random() * list.length)];

function decide(game, seat, profile) {
    const random = createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 2654435761) ^ (seat + 1)) >>> 0);
    const alive = candidatesOf(game.faces, game.asked[seat], game.missed[seat]);
    const guess = () => ({ type: 'guess', face: pickOne(alive, random) });
    if (game.solved !== null || alive.length <= profile.gamble) return guess();
    // つよい CPU は、次の番で相手が当てられるときは、いま賭ける
    if (profile.best === 1 && candidatesOf(game.faces, game.asked[1 - seat], game.missed[1 - seat]).length === 1) return guess();
    if (alive.length <= 4 && random() < profile.rush) return guess();

    const open = QUESTIONS.filter(x => !game.asked[seat].some(a => a.q === x.id))
        .map(x => ({ id: x.id, yes: alive.filter(i => hasFeature(game.faces[i], x.id)).length }));
    const useful = open.filter(x => x.yes > 0 && x.yes < alive.length);
    if (!open.length || !useful.length) return guess();
    if (random() < profile.wild) return { type: 'ask', q: pickOne(open, random).id };
    if (random() >= profile.best) return { type: 'ask', q: pickOne(useful, random).id };
    const gap = (x) => Math.abs(alive.length - 2 * x.yes);
    const min = Math.min(...useful.map(gap));
    return { type: 'ask', q: pickOne(useful.filter(x => gap(x) === min), random).id };
}

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (seat === undefined || !game.actors().includes(seat)) return false;
    return game.applyCommand(seat, decide(game, seat, profile));
}

export function suggest(game, seat) {
    return game.actors().includes(seat) ? decide(game, seat, PROFILES.strong) : null;
}
