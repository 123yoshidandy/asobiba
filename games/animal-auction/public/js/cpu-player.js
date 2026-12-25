/**
 * CPU の手を決める（DOM に触れない）
 * - 見るのは、その席のビューだけ。ほかの人のお金は、場にあるお金の合計とお金の札の枚数から推し量る
 * - ゲームの乱数は使わない。迷いは、シードと手数と席から作った別の乱数で決める
 * - easy（やさしい）：ほとんどを、打てる手からでたらめに選ぶ
 * - normal（ふつう）：動物の点だけを見て値をつけ、持ちかけのお金はいいかげんに選ぶ
 * - strong（つよい）：持っている枚数と残りの札、自分と相手のお金から値打ちを見積もる
 */

import { ANIMALS, COPIES, DECK_SIZE, INCOMES, START_MONEY, STEP, total, payment } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.1, smart: false },
    normal: { sensible: 1, smart: false },
    strong: { sensible: 1, smart: true }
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

const pick = (list, random) => list[Math.floor(random() * list.length)];

// money から、target に近い額の札の組を選ぶ（target 以上。足りなければ全部）
function cardsFor(money, target) {
    const found = payment(money, Math.ceil(target / STEP) * STEP);
    return found ?? money.filter(v => v > 0);
}

// ビューから分かること：ほかの人のお金の見積もり
function estimates(view) {
    const drawn = DECK_SIZE - view.deckLeft;
    const income = Object.entries(INCOMES).reduce((sum, [at, value]) => sum + (drawn >= Number(at) ? value : 0), 0);
    const all = view.players.length * (total(START_MONEY) + income);
    const mine = view.players[view.you].money;
    const others = view.players.filter(p => p.id !== view.you);
    const cards = others.reduce((sum, p) => sum + p.moneyCards, 0) || 1;
    return view.players.map(p => (p.id === view.you ? total(mine) : (all - total(mine)) * p.moneyCards / cards));
}

// 1点あたりに使えるお金：持っているお金と、これから自分が手に入れそうな点から
function rate(view) {
    const held = ANIMALS.map((_, k) => view.players.reduce((sum, p) => sum + p.animals[k], 0));
    const left = ANIMALS.reduce((sum, a, k) => sum + a.points * (COPIES - held[k]) / COPIES, 0);
    return total(view.players[view.you].money) / Math.max(250, left / view.players.length * 1.3);
}

// この動物の札1枚が、自分にとって何点分か
function worth(view, animal) {
    const me = view.players[view.you];
    const mine = me.animals[animal];
    const theirs = Math.max(...view.players.filter(p => p.id !== view.you).map(p => p.animals[animal]));
    const weight = [0.75, 1.05, 1.5, 2.4][mine] ?? 0;
    return ANIMALS[animal].points * (mine === 0 && theirs >= 2 ? weight + 0.25 : weight);
}

// せりで、いくらまで出すか
function limit(view, profile, random) {
    const { animal } = view.lot;
    const mine = total(view.players[view.you].money);
    let value;
    if (profile.smart) value = worth(view, animal) * rate(view) * (0.9 + random() * 0.2);
    else value = ANIMALS[animal].points * (0.2 + random() * 0.6);
    return Math.min(mine, Math.floor(value / STEP) * STEP);
}

function chooseBid(view, profile, random) {
    const range = view.options.range;
    if (!range) return { type: 'pass' };
    // 同じせりの中で限度がぶれないように、せりごとの乱数を使う
    const max = limit(view, profile, random);
    if (range.min > max) return { type: 'pass' };
    const step = profile.smart ? STEP : STEP * (1 + Math.floor(random() * 3));
    return { type: 'bid', amount: Math.min(range.min - STEP + step, max) };
}

function chooseDecide(view, profile) {
    const { high, animal } = view.lot;
    if (!view.options.keep) return { type: 'sell' };
    const mine = view.players[view.you].animals[animal];
    if (!profile.smart) return { type: high <= ANIMALS[animal].points * 0.3 && mine > 0 ? 'keep' : 'sell' };
    return { type: high <= worth(view, animal) * rate(view) ? 'keep' : 'sell' };
}

function chooseTurn(view, profile, random) {
    const { auction, trades } = view.options;
    const me = view.players[view.you];
    const money = me.money;
    if (!profile.smart) {
        if (auction && (trades.length === 0 || random() < 0.7)) return { type: 'auction' };
        const { target, animal } = pick(trades, random);
        return { type: 'trade', target, animal, money: cardsFor(money, total(money) * random() * 0.5) };
    }
    const est = estimates(view);
    const per = rate(view);
    let best = null;
    for (const { target, animal } of trades) {
        const mine = me.animals[animal];
        const theirs = view.players[target].animals[animal];
        const together = mine + theirs === COPIES;
        const stake = ANIMALS[animal].points * (together ? 1.2 : 0.55 + 0.1 * (mine + theirs));
        // 相手が惜しまず出しそうなお金
        const defend = Math.min(est[target], stake * theirs / (mine + theirs) * per * 1.3);
        const offer = Math.min(total(money), Math.ceil((defend * (0.75 + random() * 0.4) + STEP) / STEP) * STEP);
        const chance = Math.max(0.05, Math.min(0.95, offer / (offer + defend * 0.6 + 1)));
        const gain = chance * stake * theirs / COPIES - (1 - chance) * ANIMALS[animal].points * mine / COPIES;
        const value = gain - offer / Math.max(0.3, per) * 0.12;
        if (!best || value > best.value) best = { value, target, animal, offer };
    }
    if (best && (!auction || best.value > 40 + random() * 40)) {
        return { type: 'trade', target: best.target, animal: best.animal, money: cardsFor(money, best.offer) };
    }
    return { type: 'auction' };
}

function chooseAnswer(view, profile, random) {
    const me = view.players[view.you];
    const money = me.money;
    const { from, animal, cards } = view.trade;
    if (!profile.smart) {
        if (random() < 0.4) return { type: 'accept' };
        return { type: 'counter', money: cardsFor(money, total(money) * random() * 0.6) };
    }
    const est = estimates(view);
    const mine = me.animals[animal];
    const theirs = view.players[from].animals[animal];
    // 出した枚数が多いほど、高いと見る
    const guess = cards === 0 ? 0 : est[from] * Math.min(1, cards / Math.max(1, view.players[from].moneyCards + cards)) * 1.1;
    const keep = ANIMALS[animal].points * (mine + theirs === COPIES ? 1.2 : 0.55 + 0.1 * (mine + theirs)) * rate(view) * 1.3;
    const need = Math.ceil((guess * (0.85 + random() * 0.4) + STEP) / STEP) * STEP;
    if (need <= total(money) && need <= Math.max(keep, STEP * 2)) return { type: 'counter', money: cardsFor(money, need) };
    // 勝てそうにないときは、ときどき安い額でかまをかけず、受け入れて相手のお金を取る
    return { type: 'accept' };
}

// でたらめな、打てる手
function randomCommand(view, random) {
    const money = view.you === null ? [] : view.players[view.you].money;
    const some = () => money.filter(() => random() < 0.3);
    if (view.phase === 'turn') {
        const { auction, trades } = view.options;
        if (auction && (trades.length === 0 || random() < 0.8)) return { type: 'auction' };
        return { type: 'trade', ...pick(trades, random), money: some() };
    }
    if (view.phase === 'bid') {
        const range = view.options.range;
        if (!range || random() < 0.55) return { type: 'pass' };
        return { type: 'bid', amount: range.min };
    }
    if (view.phase === 'decide') return { type: view.options.keep && random() < 0.5 ? 'keep' : 'sell' };
    return random() < 0.5 ? { type: 'accept' } : { type: 'counter', money: some() };
}

export function chooseCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logTotal });
    const random = cpuRandom(game, seat);
    if (random() >= profile.sensible) return randomCommand(view, random);
    if (view.phase === 'turn') return chooseTurn(view, profile, random);
    if (view.phase === 'bid') {
        // 同じせりの間は、同じ乱数で限度を決める
        const lotRandom = createRandom((game.options.seed ^ Math.imul(game.deck.length * 8 + seat + 1, 0x2C1B3C6D)) >>> 0);
        return chooseBid(view, profile, lotRandom);
    }
    if (view.phase === 'decide') return chooseDecide(view, profile);
    return chooseAnswer(view, profile, random);
}

// おすすめの手（いつも「つよい」で考える）。自分の番でなければ null
export function suggest(game, seat) {
    if (!game.actors().includes(seat)) return null;
    return chooseCommand(game, seat, PROFILES.strong);
}

export function runCpuStep(game, seat, profile) {
    return game.applyCommand(seat, chooseCommand(game, seat, profile));
}
