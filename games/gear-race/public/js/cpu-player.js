/**
 * CPU の手を決める（DOM に依存しない）
 * 手はビュー（その席に見える情報）だけから決めるので、ほかの車の手札・山札・今の番の選択は使わない
 * ゲームの乱数は使わず、迷いは、シードと手数と席から作った別の乱数を使う
 *
 * 強さ
 * - やさしい：打てる手からでたらめに選ぶ
 * - ふつう：熱を使わない中で、速く走る
 * - つよい：熱の残り、次の角までの距離、手札の残り、冷却を考える
 * - ヒント：つよいと同じ
 */

import { canShift, needCards, coolOf, HEAT } from './game.js';
import { createGameView } from './game-view.js';
import { drive, slipFrom, nextCorner } from './track.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { kind: 'easy' },
    normal: { kind: 'normal' },
    strong: { kind: 'strong' },
    hint: { kind: 'strong' }
};

export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

export const normalizeLevel = createNormalizeLevel();

export function cpuActors(game) {
    return game.actors().filter(seat => game.players[seat].isCPU);
}

const cpuRandom = (game, seat) => createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 2654435761) ^ Math.imul(seat + 1, 40503)) >>> 0);
const pickOne = (list, random) => list[Math.floor(random() * list.length)];

// 手札から n 枚を選ぶ組（同じ数字の組は1つ）
function choices(cards, n) {
    const found = new Map();
    const walk = (start, picked) => {
        if (picked.length === n) return found.set(picked.join(), picked);
        for (let i = start; i < cards.length; i++) walk(i + 1, [...picked, cards[i]]);
        return undefined;
    };
    walk(0, []);
    return [...found.values()];
}

function plans(view) {
    const me = view.players[view.you];
    const speedCards = view.hand.filter(c => c !== HEAT);
    return [1, 2, 3, 4].filter(g => canShift(me.gear, g, me.engine))
        .flatMap(gear => choices(speedCards, needCards(gear, view.hand)).map(cards => ({ gear, cards })));
}

// この手で走った結果（ほかの車は今の位置にいると考える）
export function outcome(view, plan) {
    const me = view.players[view.you];
    const shift = Math.abs(plan.gear - me.gear) === 2 ? 1 : 0;
    const speed = plan.cards.reduce((a, b) => a + b, 0);
    const run = drive(view.course, me.progress, speed, me.engine - shift);
    const others = view.players.filter(p => p.id !== me.id).map(p => p.progress);
    const slip = run.spin ? 0 : slipFrom(view.course, run.to, speed, others);
    return { speed, to: run.to + slip, heat: run.cost + shift, spin: run.spin, slip };
}

function score(view, plan) {
    const me = view.players[view.you];
    const r = outcome(view, plan);
    if (r.to >= view.goal) return 1000 + r.to;
    const heatInHand = view.hand.filter(c => c === HEAT).length;
    const cooled = Math.min(coolOf(plan.gear), heatInHand);
    const engine = me.engine - r.heat + cooled;
    // 残りが短いほど、熱を取っておく値打ちは下がる
    const left = view.goal - r.to;
    const heatCost = Math.min(1, left / 30) * (engine >= 3 ? 1.1 : engine >= 1 ? 2.0 : 3.0);
    let v = (r.to - me.progress) - r.heat * heatCost + cooled * 2.2;
    if (r.spin) v -= 7;
    // 次の番に、残った札で角を無理なく通れるか
    const rest = view.hand.filter(c => c !== HEAT);
    for (const card of plan.cards) rest.splice(rest.indexOf(card), 1);
    const next = nextCorner(view.course, r.to);
    const gear = r.spin ? 1 : plan.gear;
    const low = [...rest].sort((a, b) => a - b).slice(0, Math.max(1, gear - 1)).reduce((a, b) => a + b, 0);
    if (low >= next.distance && low > next.limit) v -= Math.max(0, low - next.limit - engine) * 2 + (low - next.limit) * 0.5;
    // 高いギアは速さを出しやすい。小さい札は角の手前に取っておく
    v += gear * 0.7;
    v += rest.filter(c => c <= 2).length * 0.25;
    return v;
}

function choose(game, seat, profile) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    const view = createGameView(game, seat, { since: game.logTotal });
    const list = plans(view);
    const random = cpuRandom(game, seat);
    let pick;
    if (profile.kind === 'easy') pick = pickOne(list, random);
    else if (profile.kind === 'normal') {
        const rated = list.map(plan => {
            const r = outcome(view, plan);
            return { plan, v: (r.to - view.players[seat].progress) - r.heat * 3 - (r.spin ? 8 : 0) + random() * 3 };
        });
        pick = rated.sort((a, b) => b.v - a.v)[0].plan;
    } else pick = list.map(plan => ({ plan, v: score(view, plan) })).sort((a, b) => b.v - a.v)[0].plan;
    return { type: 'plan', gear: pick.gear, cards: pick.cards };
}

// CPU が1手打つ。打てたら true
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    const move = choose(game, seat, profile);
    return move ? game.applyCommand(seat, move) : false;
}

// おすすめの手（選んだ強さには左右されない）。打てなければ null
export function suggest(game, seat) {
    return choose(game, seat, PROFILES.hint);
}

