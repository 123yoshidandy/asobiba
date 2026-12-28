/**
 * CPU とヒント。使うのは、顔の一覧と、自分がした質問の答え（公開の情報）だけ。相手の顔は見ない
 */

import { candidatesOf } from './game.js';
import { QUESTIONS, hasFeature } from './faces.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const normalizeLevel = createNormalizeLevel();
export const CPU_OPTIONS = [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }];

// best：残りを半分に分ける質問を選ぶ割合。gamble：残りがこの数以下なら言い当てる
// sensible：やさしいが、ふつうの手を選ぶ割合（ほかはでたらめな手）
// poor：でたらめのうち、残りが1人も減らない質問をわざと選ぶ割合。guess：そのほかのうち、言い当てる割合
// exact：つよいは、自分と相手の残り人数と、先手かどうかから勝ち目を数えて、いちばん高い手を選ぶ
export const PROFILES = {
    easy: { sensible: 0.15, poor: 0.6, guess: 0.08 },
    normal: { best: 0.3, gamble: 2 },
    strong: { exact: true }
};

const pickOne = (list, random) => list[Math.floor(random() * list.length)];

// ---- 勝ち目の計算（引き分けは 0.5） ----

// 当てたとき：先に始めた人が当てると、相手（残り m 人）に最後の1回がある
const winNow = (first, m) => (first ? 1 - 0.5 / m : 1);
// 言い当てる手と、残り n 人を k 人と n-k 人に分ける質問の勝ち目
const guessValue = (n, m, first) => winNow(first, m) / n + (n > 1 ? (1 - 1 / n) * (1 - value(m, n - 1, !first)) : 0);
const askValue = (n, k, m, first) => (k / n) * (1 - value(m, k, !first)) + ((n - k) / n) * (1 - value(m, n - k, !first));

const memo = new Map();
// 自分の番で、自分の候補が n 人、相手の候補が m 人のときの勝ち目（この先は、どんな分け方の質問もあるとみる）
function value(n, m, first) {
    const key = (n * 32 + m) * 2 + (first ? 1 : 0);
    let best = memo.get(key);
    if (best === undefined) {
        best = guessValue(n, m, first);
        for (let k = 1; k <= n / 2; k++) best = Math.max(best, askValue(n, k, m, first));
        memo.set(key, best);
    }
    return best;
}

function decide(game, seat, profile) {
    const random = createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 2654435761) ^ (seat + 1)) >>> 0);
    const alive = candidatesOf(game.faces, game.asked[seat], game.missed[seat]);
    const guess = () => ({ type: 'guess', face: pickOne(alive, random) });
    if (game.solved !== null || alive.length === 1) return guess();

    const open = QUESTIONS.filter(x => !game.asked[seat].some(a => a.q === x.id))
        .map(x => ({ id: x.id, yes: alive.filter(i => hasFeature(game.faces[i], x.id)).length }));
    const useful = open.filter(x => x.yes > 0 && x.yes < alive.length);
    const ask = (x) => ({ type: 'ask', q: x.id });

    if (profile.sensible !== undefined) {
        if (random() < profile.sensible) profile = PROFILES.normal;
        else {
            const poor = open.filter(x => x.yes === 0 || x.yes === alive.length);
            if (poor.length && random() < profile.poor) return ask(pickOne(poor, random));
            return !open.length || random() < profile.guess ? guess() : ask(pickOne(open, random));
        }
    }
    if (!useful.length) return guess();
    if (profile.exact) {
        const n = alive.length;
        const m = candidatesOf(game.faces, game.asked[1 - seat], game.missed[1 - seat]).length;
        const first = game.first === seat;
        const scored = useful.map(x => ({ x, v: askValue(n, x.yes, m, first) }));
        const top = Math.max(...scored.map(o => o.v));
        return guessValue(n, m, first) > top ? guess() : ask(pickOne(scored.filter(o => o.v >= top - 1e-12), random).x);
    }
    if (alive.length <= profile.gamble) return guess();
    // 乱数を引く回数は変えない（同じ局面で、同じ手になるように）
    if (alive.length <= 4) random();
    random();
    if (random() >= profile.best) return ask(pickOne(useful, random));
    const gap = (x) => Math.abs(alive.length - 2 * x.yes);
    const min = Math.min(...useful.map(gap));
    return ask(pickOne(useful.filter(x => gap(x) === min), random));
}

export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (seat === undefined || !game.actors().includes(seat)) return false;
    return game.applyCommand(seat, decide(game, seat, profile));
}

export function suggest(game, seat) {
    return game.actors().includes(seat) ? decide(game, seat, PROFILES.strong) : null;
}
