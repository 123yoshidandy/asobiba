/**
 * CPU とヒント。見えている盤とお金だけを使う（次のさいころとくじの順は見ない）
 * CPU の迷いは、シード・手数・席から作った別の乱数で決める（ゲームの乱数は使わない）
 */

import { createRandom } from './random.js';
import { CPU_LEVEL_LABELS, createNormalizeLevel } from './cpu-levels.js';
import { SQUARES, GROUPS, STOPS, groupSquares, isOwnable, rentOf } from './town.js';
import { OFFER_RATES } from './game.js';

export const LEVELS = CPU_LEVEL_LABELS;
export const PROFILES = {
    // offerChance：自分の番に、相手の土地を値段の1.5倍で持ちかける割合（始めたばかりの人は、欲しい土地にすぐお金を出す）
    easy: { id: 'easy', offerChance: 0.12 },
    normal: { id: 'normal', reserve: 350, buyRate: 0.62, buildReserve: 700, offers: false },
    strong: { id: 'strong', reserve: 60, buyRate: 1, buildReserve: 120, offers: true }
};
export const normalizeLevel = createNormalizeLevel();

const cpuRandom = (game, seat) => createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 0x9e3779b1) ^ (seat << 7)) >>> 0);

export const cpuActors = (game) => game.actors().filter(s => game.players[s].isCPU);

// その土地を seat が持つことの値打ち（組がそろう・相手の組を止める）
function landValue(game, seat, square) {
    const s = SQUARES[square];
    if (s.type === 'stop') {
        const have = STOPS.filter(i => i !== square && game.owner[i] === seat).length;
        return s.price * (have ? 1.6 : 1);
    }
    const others = groupSquares(s.group).filter(i => i !== square);
    const mine = others.filter(i => game.owner[i] === seat).length;
    let value = s.price * (1 + 0.3 * mine);
    if (mine === others.length) value += s.price * 2.5;
    const rival = others.length > 0 && others.every(i => game.owner[i] !== null && game.owner[i] === game.owner[others[0]] && game.owner[i] !== seat);
    if (rival) value += s.price * 1.5;
    return value;
}

// 相手の盤の家賃の高いところに備える額
const danger = (game, seat) => Math.max(0, ...game.owner.map((o, i) => (o !== null && o !== seat ? game.rent(i) : 0)));

const reserveOf = (game, seat, base) => Math.max(base, Math.min(350, danger(game, seat) * 0.6));

function bestBuild(game, seat, reserve) {
    const spots = game.owner.map((_, i) => i).filter(i => game.canBuild(seat, i) && game.players[seat].cash - GROUPS[SQUARES[i].group].build >= reserve);
    // 家賃の伸びが大きい順
    spots.sort((a, b) => gain(game, b) - gain(game, a));
    return spots[0];
}
const gain = (game, i) => (rentOf(i, game.houses[i] + 2) - game.rent(i)) / GROUPS[SQUARES[i].group].build;

function bestOffer(game, seat) {
    if (game.offered) return null;
    const player = game.players[seat];
    for (let i = 0; i < SQUARES.length; i++) {
        const s = SQUARES[i];
        if (s.type !== 'land' || game.owner[i] === null || game.owner[i] === seat || !game.canTrade(i)) continue;
        // これを手に入れると組がそろうときだけ持ちかける
        if (!groupSquares(s.group).every(j => j === i || game.owner[j] === seat)) continue;
        for (const rate of [...OFFER_RATES].reverse()) {
            if (player.cash - game.offerCash(i, rate) >= 150) return { type: 'offer', square: i, give: null, rate };
        }
    }
    return null;
}

// 持ちかけを受けるか。渡すと相手の組がそろうときは、ほとんど受けない
function accepts(game, seat, profile) {
    const { from, square, give, cash } = game.offer;
    const lose = landValue(game, seat, square) + (completes(game, from, square, give) ? SQUARES[square].price * 3 : 0);
    const get = cash + (give !== null ? landValue(game, seat, give) : 0);
    return get >= lose * (profile.id === 'strong' ? 1.15 : 1);
}
const completes = (game, seat, square, give) => SQUARES[square].type === 'land'
    && groupSquares(SQUARES[square].group).every(i => i === square || (game.owner[i] === seat && i !== give));

// やさしい：土地はめったに買わず建てない。ときどき、相手の土地を高いお金で持ちかける
function easyOffer(game, seat, rand) {
    if (game.offered) return null;
    const list = game.owner.map((_, square) => ({ type: 'offer', square, give: null, rate: 1.5 }))
        .filter(offer => !game.offerProblem(seat, offer));
    return list.length && rand() < PROFILES.easy.offerChance ? list[Math.floor(rand() * list.length)] : null;
}

function easyCommand(game, seat, rand) {
    switch (game.phase) {
        case 'buy': return { type: rand() < 0.08 ? 'buy' : 'pass' };
        case 'offer': return { type: 'answer', accept: rand() < 0.5 };
        case 'pay': {
            const spots = game.owner.map((_, i) => i).filter(i => game.canSell(seat, i));
            return { type: 'sell', square: spots[Math.floor(rand() * spots.length)] };
        }
        default: return easyOffer(game, seat, rand) ?? { type: 'roll' };
    }
}

export function chooseCommand(game, seat, profile) {
    const rand = cpuRandom(game, seat);
    if (profile.id === 'easy') return easyCommand(game, seat, rand);
    const player = game.players[seat];
    if (game.phase === 'offer') return { type: 'answer', accept: accepts(game, seat, profile) };
    if (game.phase === 'buy') {
        const s = SQUARES[player.at];
        const keep = profile.id === 'strong' ? Math.min(reserveOf(game, seat, profile.reserve), 200) : profile.reserve;
        const wanted = landValue(game, seat, player.at) > s.price * 2 ? 0 : keep;
        const buy = player.cash - s.price >= wanted && rand() < profile.buyRate;
        return { type: buy ? 'buy' : 'pass' };
    }
    if (game.phase === 'pay') {
        // 値打ちの低いものから売る
        const spots = game.owner.map((_, i) => i).filter(i => game.canSell(seat, i));
        const cost = (i) => (game.houses[i] ? 1 : landValue(game, seat, i) / SQUARES[i].price);
        spots.sort((a, b) => cost(a) - cost(b) || game.saleValue(a) - game.saleValue(b));
        return { type: 'sell', square: spots[0] };
    }
    if (profile.offers) {
        const offer = bestOffer(game, seat);
        // 同じ持ちかけを何度も断られないように、ときどきだけ
        if (offer && rand() < 0.3) return offer;
    }
    // 残りの番が少ないと、建てても総資産は増えないが、家賃は取れる
    const spot = bestBuild(game, seat, profile.id === 'strong' ? reserveOf(game, seat, profile.buildReserve) : profile.buildReserve);
    if (spot !== undefined) return { type: 'build', square: spot };
    return { type: 'roll' };
}

// ヒント：自分の番でなければ null。強さは固定
export function suggest(game, seat) {
    if (game.actors()[0] !== seat) return null;
    const command = chooseCommand(game, seat, PROFILES.strong);
    if (command.type !== 'offer') return command;
    return game.offerProblem(seat, command) ? { type: 'roll' } : command;
}

export function runCpuStep(game, seat, profile = PROFILES.normal) {
    if (seat === undefined) return false;
    if (game.applyCommand(seat, chooseCommand(game, seat, profile))) return true;
    // 断られたら、必ず進む手を打つ
    const fallback = { roll: { type: 'roll' }, buy: { type: 'pass' }, offer: { type: 'answer', accept: false } }[game.phase]
        ?? { type: 'sell', square: game.owner.findIndex((_, i) => isOwnable(i) && game.canSell(seat, i)) };
    return game.applyCommand(seat, fallback);
}
