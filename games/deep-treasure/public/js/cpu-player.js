/**
 * CPU の手を決める（DOM に依存しない）
 * 使うのは全員に見える情報だけ（手持ち・真珠・並んだ人物・評定の場・めくられた札）。山札の並びは見ない
 * ゲームの乱数は使わず、迷いは、シードと手数と席から作った別の乱数を使う
 *
 * 強さ
 * - やさしい：打てる手からでたらめに選ぶ
 * - ふつう：招けるなら招き、大きい札をもらい、評定は枚数で選ぶ
 * - つよい：並んだ人物にどれだけ近づくかで札の値打ちを比べる。相手に渡る分も考える
 * - ヒント：つよいと同じ
 */

import { payment, costFor, has, DIVE_MAX } from './game.js';
import { TRIBES, lordById } from './lords.js';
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

// つよいの重み（手元で対戦させて決めた値）
export const W = { g1: 0.22, g2: 0.3, allies: 0.35, total: 0.35, pearls: 1.4, pow: 3, after: 0.6, expect: 3.4, decay: 0.3, dive: 0.1, lordBase: 1, theirs: 0.2, buy: 0.8, price: 0.3, curve: 2 };

const powerWorth = { spring: 5, deep: 3, ease: 4, crown: 7 };
const lordWorth = (lord) => lord.points + (lord.power ? powerWorth[lord.power] : 0);

// 人物への近さ（0〜1）。使う部族の数に合わせて、値の大きい部族から数える
function progress(player, lord) {
    const sums = TRIBES.map(() => 0);
    player.hand.forEach(c => { sums[c.t] += c.v; });
    const others = sums.filter((_, t) => t !== lord.tribe).sort((a, b) => b - a).slice(0, lord.kinds - 1);
    const need = costFor(player, lord);
    const kindsShort = (sums[lord.tribe] ? 0 : 1) + others.filter(v => !v).length;
    const have = Math.min(need, sums[lord.tribe] + others.reduce((a, b) => a + b, 0) + Math.min(player.pearls, 3));
    return Math.max(0, have / need - kindsShort * 0.18);
}

// 手持ちと真珠の値打ち
function worth(game, player) {
    const goals = game.market.map(id => lordById(id))
        .map(lord => lordWorth(lord) * progress(player, lord) ** W.curve)
        .sort((a, b) => b - a);
    const allies = TRIBES.reduce((sum, _, t) => sum + Math.max(0, ...player.hand.filter(c => c.t === t).map(c => c.v)), 0);
    const total = player.hand.reduce((sum, c) => sum + c.v, 0);
    return (goals[0] ?? 0) * W.g1 + (goals[1] ?? 0) * W.g2 + allies * W.allies + total * W.total + player.pearls * W.pearls;
}

const withCards = (player, cards, pearls = 0) => ({ ...player, hand: [...player.hand, ...cards], pearls: player.pearls + pearls });
const gainOf = (game, player, cards, pearls = 0) => worth(game, withCards(player, cards, pearls)) - worth(game, player);

// 招く値打ち：人物の点と力から、払う分を引く
function recruitGain(game, player, lord, pay) {
    const after = { ...player, hand: player.hand.filter((_, i) => !pay.cards.includes(i)), pearls: player.pearls - pay.pearls, lords: [...player.lords, lord.id] };
    const last = after.lords.length >= game.goal ? 3 : 0;
    return lord.points * W.lordBase + (lord.power ? powerWorth[lord.power] * W.pow / 2 : 0) + last + (worth(game, after) - worth(game, player)) * W.after + (has(player, 'crown') ? 2 : 0);
}

function decideStrong(game, seat) {
    const me = game.players[seat];
    if (game.phase === 'offer') {
        const price = game.dive.bought.length + 1;
        const card = game.dive.card;
        const diver = game.players[game.turn];
        const mine = gainOf(game, me, [card], -price);
        const theirs = gainOf(game, diver, [card]);
        return { type: mine + theirs * W.theirs > W.buy + price * W.price ? 'buy' : 'pass' };
    }
    if (game.phase === 'decide') {
        const { card, count } = game.dive;
        if (card.t === null) return { type: count >= DIVE_MAX || Math.min(count, 3) >= 2 || me.pearls < 1 ? 'fight' : 'dive' };
        if (count >= DIVE_MAX) return { type: 'take' };
        const bonus = has(me, 'deep') ? 1 : 0;
        const gain = gainOf(game, me, [card], bonus);
        return { type: gain >= W.expect - (count - 1) * W.decay ? 'take' : 'dive' };
    }
    let best = { command: { type: 'dive' }, value: W.expect + W.dive };
    const consider = (command, value) => { if (value > best.value) best = { command, value }; };
    game.market.forEach(id => {
        const lord = lordById(id);
        const pay = payment(me, lord);
        if (pay) consider({ type: 'recruit', id }, recruitGain(game, me, lord, pay));
    });
    game.council.forEach((pile, tribe) => {
        if (pile.length) consider({ type: 'council', tribe }, gainOf(game, me, pile));
    });
    return best.command;
}

function decideNormal(game, seat) {
    const me = game.players[seat];
    if (game.phase === 'offer') return { type: game.dive.card.v >= 4 && game.dive.bought.length === 0 ? 'buy' : 'pass' };
    if (game.phase === 'decide') {
        const { card, count } = game.dive;
        if (card.t === null) return { type: 'fight' };
        return { type: count >= DIVE_MAX || card.v >= 3 ? 'take' : 'dive' };
    }
    const options = game.market.map(id => lordById(id)).filter(lord => payment(me, lord)).sort((a, b) => b.points - a.points);
    if (options.length) return { type: 'recruit', id: options[0].id };
    const tribe = game.council.reduce((best, pile, t) => (pile.length > game.council[best].length ? t : best), 0);
    return game.council[tribe].length >= 3 ? { type: 'council', tribe } : { type: 'dive' };
}

function decideEasy(game, seat, random) {
    const me = game.players[seat];
    if (game.phase === 'offer') return { type: random() < 0.3 ? 'buy' : 'pass' };
    if (game.phase === 'decide') {
        const { card, count } = game.dive;
        const stop = card.t === null ? 'fight' : 'take';
        return { type: count >= DIVE_MAX || random() < 0.5 ? stop : 'dive' };
    }
    const list = [{ type: 'dive' }, { type: 'dive' }];
    game.council.forEach((pile, tribe) => { if (pile.length) list.push({ type: 'council', tribe }); });
    game.market.forEach(id => { if (payment(me, lordById(id))) list.push({ type: 'recruit', id }); });
    return pickOne(list, random);
}

function choose(game, seat, profile) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    if (profile.kind === 'strong') return decideStrong(game, seat);
    if (profile.kind === 'normal') return decideNormal(game, seat);
    return decideEasy(game, seat, cpuRandom(game, seat));
}

// CPU が1手打つ。打てたら true
export function runCpuStep(game, seat, profile = PROFILES.normal) {
    const command = choose(game, seat, profile);
    return command ? game.applyCommand(seat, command) : false;
}

// おすすめの手（選んだ強さには左右されない）。打てなければ null
export function suggest(game, seat) {
    return choose(game, seat, PROFILES.hint);
}
