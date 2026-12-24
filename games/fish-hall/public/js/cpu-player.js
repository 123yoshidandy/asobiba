/**
 * CPU の手を決める（DOM に依存しない）
 * 手はビュー（全員に見える情報）だけから決めるので、次に出る魚は使わない
 * ゲームの乱数は使わず、迷いは、シードと手数と席から作った別の乱数を使う
 *
 * 強さ
 * - やさしい：打てる手からでたらめに選ぶ
 * - ふつう：えさを足しながら、人気の高い魚を買う
 * - つよい：残りの営業・えさとお金・流行を見込んで、2回の行動を組み合わせる
 * - ヒント：つよいと同じ
 */

import { MAX_TANKS, PRICE, FEED, POSTER, ROUNDS, WIDEN, TANK_SIZE, newTank } from './game.js';
import { createGameView } from './game-view.js';
import { SPECIES, refusal, showOf, foodOf } from './fish.js';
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

// 自分の状態と市場だけを写して、行動を試す
function moves({ me, market }) {
    const list = [{ type: 'poster' }];
    market.forEach((id, slot) => {
        if (id === null || SPECIES[id].cost > me.coins) return;
        me.tanks.forEach((tank, t) => { if (!refusal(tank, id)) list.push({ type: 'buy', slot, tank: t }); });
    });
    if (me.coins >= PRICE.feed) list.push({ type: 'feed' });
    if (me.coins >= PRICE.tank && me.tanks.length < MAX_TANKS) list.push({ type: 'tank' });
    if (me.coins >= PRICE.widen) me.tanks.forEach((tank, t) => { if (!tank.widened) list.push({ type: 'widen', tank: t }); });
    return list;
}

function apply({ me, market }, move) {
    const next = { ...me, tanks: me.tanks.map(t => ({ ...t, fish: [...t.fish] })) };
    const shelf = [...market];
    if (move.type === 'buy') {
        const id = shelf[move.slot];
        next.coins -= SPECIES[id].cost;
        next.tanks[move.tank].fish.push(id);
        shelf[move.slot] = null;
    } else if (move.type === 'feed') {
        next.coins -= PRICE.feed;
        next.food += FEED;
    } else if (move.type === 'tank') {
        next.coins -= PRICE.tank;
        next.tanks.push(newTank());
    } else if (move.type === 'widen') {
        next.coins -= PRICE.widen;
        next.tanks[move.tank].size += WIDEN;
        next.tanks[move.tank].widened = true;
    } else next.coins += POSTER;
    return { me: next, market: shelf };
}

// 残りの営業で得られそうな評判。あとの番にお金を魚へ替えていく分（extra）も見込む
function value({ me }, view) {
    const left = ROUNDS - view.round + 1;
    let coins = me.coins;
    let food = me.food;
    let total = 0;
    let extra = 0;
    const need = me.tanks.reduce((sum, t) => sum + t.fish.reduce((a, id) => a + foodOf(id), 0), 0);
    let free = me.tanks.reduce((sum, t) => sum + t.size - t.fish.reduce((a, id) => a + SPECIES[id].size, 0), 0);
    let buyable = (MAX_TANKS - me.tanks.length) * TANK_SIZE + me.tanks.filter(t => !t.widened).length * WIDEN;
    for (let i = 0; i < left; i++) {
        // 今回の営業のえさは、今の行動で買う分だけ。次の回からは、番で買い足せると考える
        while (i > 0 && food < need && coins >= PRICE.feed) {
            coins -= PRICE.feed;
            food += FEED;
        }
        const theme = i === 0 ? view.theme : i === 1 ? view.nextTheme ?? 'variety' : 'variety';
        const show = showOf(me.tanks, food, theme);
        food -= show.eaten;
        const appeal = show.appeal + extra;
        total += appeal;
        coins += 4 + Math.floor(appeal / 2) - extra * 0.2;
        if (i === left - 1) break;
        // 次の営業までに、1番ぶん（2回の行動）のお金を魚と水そうに使う
        let room = Math.min(9, Math.max(0, coins));
        const inFree = Math.min(room / 1.25, free * 1.8);
        free -= inFree / 1.8;
        room -= inFree * 1.25;
        const inNew = Math.min(room / 1.9, buyable * 1.8);
        buyable -= inNew / 1.8;
        coins -= inFree * 1.25 + inNew * 1.9;
        extra += inFree + inNew;
    }
    return total + Math.min(coins, 10) * (left > 1 ? 0.3 : 0.01);
}

function decideStrong(view) {
    const start = { me: view.players[view.you], market: view.market };
    let best = null;
    for (const move of moves(start)) {
        const after = apply(start, move);
        let v = value(after, view);
        if (view.left > 1) v = Math.max(...moves(after).map(second => value(apply(after, second), view)));
        // 同じなら、先に効く手
        v += value(after, view) * 0.001;
        if (!best || v > best.v) best = { move, v };
    }
    return best.move;
}

function decideNormal(view, random) {
    const me = view.players[view.you];
    const list = moves({ me, market: view.market });
    const need = me.tanks.reduce((sum, t) => sum + t.fish.reduce((a, id) => a + foodOf(id), 0), 0);
    const feed = list.find(m => m.type === 'feed');
    if (feed && me.food < need) return feed;
    const buys = list.filter(m => m.type === 'buy').map(move => ({ move, v: SPECIES[view.market[move.slot]].appeal + random() * 4 })).sort((a, b) => b.v - a.v);
    if (buys.length) return buys[0].move;
    const room = list.find(m => m.type === 'tank') ?? list.find(m => m.type === 'widen');
    if (room && me.coins >= 10) return room;
    return { type: 'poster' };
}

function choose(game, seat, profile) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    const view = createGameView(game, seat, { since: game.logTotal });
    if (profile.kind === 'strong') return decideStrong(view);
    const random = cpuRandom(game, seat);
    if (profile.kind === 'normal') return decideNormal(view, random);
    const list = moves({ me: view.players[seat], market: view.market });
    return pickOne(list, random);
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
