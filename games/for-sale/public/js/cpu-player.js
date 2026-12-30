/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（山札の並び、除いたカード、後半にほかの人が先に出した物件はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 物件の値打ちは、売りでもらえそうな小切手の額（物件の数のおよそ半分）と見る
 * - 競り：一番高い物件と一番安い物件の値打ちの差に、控えめさの係数を掛けた額まで上げ、超えたら降りる
 * - 売り：ほかの人の残りの物件から、自分の物件が何番目になりそうかを見積もり、
 *   その順位でもらえそうな小切手から、その物件を後に残したときの値打ちを引いた分が、一番大きい物件を出す
 * - easy（やさしい）は、1割ほどだけふつうの手を打ち、あとは打てる手（降りる・上げる額・売る物件）からでたらめに選ぶ
 * - normal（ふつう）は、上の見積もりに揺れと、ときどきの誤りを混ぜる（強すぎないように）
 * - strong（つよい）は、打てる手ごとに、ゲームの終わりまで試し打ちして、点差と勝ちの多い手を選ぶ。
 *   試し打ちでは、まだ出ていない物件と小切手を、残りの中身から混ぜ直して配る（本当の並びと、ゲームの乱数は使わない）。ほかの人が後半に出す札は見ずに、決め直す
 *   ほかの人の打ち方は、この対局でここまでに見えた競りと売りから、席ごとに見立てる（readStyles・readSellers。はじめは、ほとんどが「ふつう」）。
 *   試し打ちの回ごとに、見立ての割合で打ち方を選ぶ。競りは、相手が「ふつう」に見えないほど、試し打ちをしない決め方の手を重く見る
 * - random（強さを測る比較用。画面では選べない）は、でたらめに選ぶ
 */

import Game, { CHECKS } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom, hashSeed, shuffle } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    // sensible：ふつうの手を打つ割合（残りは、打てる手からでたらめに選ぶ）
    easy: { greed: 0.8, noise: 1.5, jump: 0.1, sellNoise: 1.5, careless: 0.08, sensible: 0.12 },
    normal: { greed: 0.8, noise: 1.5, jump: 0.1, sellNoise: 1.5, careless: 0.08 },
    // samples：山を混ぜ直して試し打ちする回数。budget：試し打ちで打つ手の数の上限（超えたら、そこまでの回で決める）。win：勝った回の加点
    // margin・wary：競りで、試し打ちをしない決め方の手より、1回あたりこの点以上よくなければ、その手を選ぶ（wary は、相手が「ふつう」に見えないほど足す分）
    strong: { greed: 0.74, noise: 0, jump: 0, sellNoise: 0, careless: 0, samples: 30, budget: 20000, win: 10, margin: 4, wary: 15 },
    random: { random: true } // でたらめに選ぶ（強さを測る比較用）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 古い保存や部屋の設定に残っている強さの名前も、3つのどれかに読み替える（知らない名前・比較用の random はふつう）
export const normalizeLevel = createNormalizeLevel();

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    if (profile.samples) return searchCommand(game, seat, profile);
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    const random = cpuRandom(game, seat);
    // やさしい：ほとんどは、打てる手からでたらめに選ぶ
    if (profile.sensible !== undefined && random() >= profile.sensible) return randomCommand(view, random);
    return view.phase === 'bid' ? decideBid(view, random, profile) : decideSale(view, random, profile);
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手を試す（必ず前に進める）
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    if (game.phase === 'bid') return game.applyCommand(seat, { type: 'pass' });
    return game.players[seat].hand.some(card => game.applyCommand(seat, { type: 'sell', card }));
}

// ---- つよい：試し打ち ----

const RAISES = [0, 1, 2, 3, 5]; // 競りで調べる額（出せる最小の額からの上乗せ）

// 試し打ち用の写し。見えない情報（山と除いた札の分かれ方・並び・ほかの人が出した札）は、写さずに作り直す
function imagine(game, random) {
    const copy = Object.create(Game.prototype);
    const deal = (deck, removed) => shuffle([...deck, ...removed].sort((a, b) => a - b), random).slice(0, deck.length);
    Object.assign(copy, {
        options: {}, random,
        players: game.players.map(p => ({ ...p, hand: [...p.hand], bought: [...p.bought], checks: [...p.checks] })),
        removedProps: [], removedChecks: [],
        propDeck: deal(game.propDeck, game.removedProps),
        checkDeck: deal(game.checkDeck, game.removedChecks),
        rounds: game.rounds, round: game.round, phase: game.phase, turn: game.turn, high: game.high,
        market: game.market.map(m => ({ ...m })), checkMarket: [...game.checkMarket],
        selected: game.players.map(() => null),
        winners: [], commands: [], logs: [], logDropped: 0, events: [], eventSeq: 0, lastError: null,
        emit: () => {}, log: () => {}
    });
    return copy;
}

// ---- 競り方の見立て ----

// 試し打ちの相手の競り方。greed：値打ちの差の何倍まで上げるか。weight：何も見ていないうちの割合
export const STYLES = [
    { name: 'usual', weight: 0.7, greed: 0.8 },   // ふつうの打ち方
    { name: 'careful', weight: 0.08, greed: 0.4 }, // 値打ちの半分ほどで降りる
    { name: 'passer', weight: 0.08 },              // すぐ降りる
    { name: 'jumper', weight: 0.07 },              // 最初に一気に吊り上げ、あとは降りる
    { name: 'pusher', weight: 0.07 }               // コインがあるかぎり上げる
];

// その競り方の人が、今の場で競る額（降りるなら 0）
function styleBid(style, { open, high, min, coins }, random) {
    let amount = 0;
    if (style.name === 'jumper') amount = high === 0 ? Math.floor(coins / 3) : 0;
    else if (style.name === 'pusher') amount = min <= coins * 0.6 ? min : 0;
    else if (style.greed) amount = min <= (worth(open.at(-1)) - worth(open[0])) * style.greed + (random() * 2 - 1) * PROFILES.normal.noise ? min : 0;
    return amount >= min && amount <= coins ? amount : 0;
}

// その競り方の人が、この選び方（amount。降りたら 0）をする確からしさ
function likelihood(style, spot, amount) {
    if (style.greed) {
        const limit = (worth(spot.open.at(-1)) - worth(spot.open[0])) * style.greed;
        const noise = PROFILES.normal.noise;
        const stay = spot.min > spot.coins ? 0 : Math.min(1, Math.max(0, (limit + noise - spot.min) / (2 * noise)));
        const p = amount === 0 ? 1 - stay : amount <= spot.min + 1 ? stay : stay * 0.05;
        return 0.05 + 0.95 * p;
    }
    const expected = styleBid(style, spot, () => 0.5);
    const close = style.name === 'jumper' ? Math.abs(amount - expected) <= 1 && (amount > 0) === (expected > 0) : amount === expected;
    return close ? 0.9 : 0.1;
}

// 売りの札の出し方。weight：何も見ていないうちの割合
export const SELLERS = [
    { name: 'usual', weight: 0.82 }, // ふつうの打ち方
    { name: 'top', weight: 0.06 },   // 高い物件から出す
    { name: 'bottom', weight: 0.06 }, // 安い物件から出す
    { name: 'any', weight: 0.06 }    // 気ままに出す
];

const styleSale = (style, hand, random) => (style.name === 'top' ? Math.max(...hand)
    : style.name === 'bottom' ? Math.min(...hand) : hand[Math.floor(random() * hand.length)]);

// この対局でここまでの売り（公開された出し方）から、席ごとに、どの出し方らしいかの割合を出す
export function readSellers(game) {
    const weights = game.players.map(() => SELLERS.map(style => style.weight));
    let checkMarket = null;
    for (const event of game.events) {
        if (event.type === 'checks') checkMarket = event.checks;
        if (event.type !== 'sale' || !checkMarket) continue;
        // 出す前の様子を、公開された結果から戻す
        const players = event.state.players.map((p) => {
            const play = event.plays.find(x => x.seat === p.id);
            const checks = [...p.checks];
            checks.splice(checks.lastIndexOf(play.check), 1);
            return { id: p.id, hand: [...p.hand, play.card].sort((a, b) => a - b), checks };
        });
        for (const { seat, card } of event.plays) {
            const hand = players[seat].hand;
            if (hand.length < 2) continue;
            const usual = decideSale({ you: seat, checkMarket, players }, () => 0.5, { sellNoise: 0, careless: 0 }).card;
            const chance = {
                usual: card === usual ? 0.7 : 0.3 / (hand.length - 1),
                top: card === hand.at(-1) ? 0.9 : 0.1 / (hand.length - 1),
                bottom: card === hand[0] ? 0.9 : 0.1 / (hand.length - 1),
                any: 1 / hand.length
            };
            const next = SELLERS.map((style, i) => weights[seat][i] * chance[style.name]);
            const total = next.reduce((a, b) => a + b, 0);
            weights[seat] = next.map(w => w / total);
        }
    }
    return weights;
}

// この対局でここまでの競り（全員に見える出来事だけ）から、席ごとに、どの競り方らしいかの割合を出す
export function readStyles(game) {
    const weights = game.players.map(() => STYLES.map(style => style.weight));
    const see = (seat, spot, amount) => {
        const next = STYLES.map((style, i) => weights[seat][i] * likelihood(style, spot, amount));
        const total = next.reduce((a, b) => a + b, 0);
        weights[seat] = next.map(w => w / total);
    };
    let open = null;
    let high = 0;
    for (const event of game.events) {
        if (event.type === 'auction') {
            open = [...event.cards];
            high = 0;
        } else if (open && (event.type === 'bid' || event.type === 'pass')) {
            const player = event.state.players[event.seat];
            const coins = player.coins + (event.paid ?? 0);
            see(event.seat, { open, high, min: high + 1, coins }, event.type === 'bid' ? event.amount : 0);
            if (event.type === 'bid') high = event.amount;
            else open = open.slice(1);
        }
    }
    return weights;
}

function sampleStyle(styles, weights, random) {
    let left = random();
    const i = weights.findIndex(w => (left -= w) < 0);
    return styles[i < 0 ? 0 : i];
}

// 試し打ちの中で、seat が選ぶ手。競りは、style があれば、その競り方で
function rolloutCommand(copy, seat, random, style) {
    if (style && style.name !== 'usual' && copy.phase === 'sell') return { type: 'sell', card: styleSale(style, copy.players[seat].hand, random) };
    if (style && style.name !== 'usual') {
        const player = copy.players[seat];
        const open = copy.market.filter(m => m.takenBy === null).map(m => m.card);
        const amount = styleBid(style, { open, high: copy.high, min: copy.high + 1, coins: player.coins }, random);
        return amount ? { type: 'bid', amount } : { type: 'pass' };
    }
    const view = {
        you: seat, phase: copy.phase, market: copy.market, checkMarket: copy.checkMarket, players: copy.players,
        options: copy.phase === 'bid' ? { range: copy.bidRange(seat) } : null
    };
    return copy.phase === 'bid' ? decideBid(view, random, PROFILES.normal) : decideSale(view, random, PROFILES.normal);
}

// seat が command を打って終わりまで進める。打った手の数を返す
function playOut(copy, seat, command, random, styles, sellers) {
    let steps = 1;
    // 後半は、ほかの人の札を、こちらの札を知らない形で先に決める
    const others = copy.phase === 'sell'
        ? copy.players.filter(p => p.id !== seat).map(p => [p.id, rolloutCommand(copy, p.id, random, sellers?.[p.id])])
        : [];
    copy.applyCommand(seat, command);
    others.forEach(([id, chosen]) => copy.applyCommand(id, chosen));
    while (!copy.isOver() && steps < 500) {
        const actors = copy.actors();
        const chosen = actors.map(id => [id, rolloutCommand(copy, id, random, (copy.phase === 'bid' ? styles : sellers)?.[id])]);
        chosen.forEach(([id, next]) => copy.applyCommand(id, next));
        steps += chosen.length;
        copy.commands.length = 0;
    }
    return steps;
}

// 相手が「ふつう」に見えないほど、読みより前の決め方を重く見る
function marginOf(profile, weights, seat) {
    const others = weights.filter((_, id) => id !== seat);
    const usual = others.reduce((sum, w) => sum + w[0], 0) / others.length;
    return profile.margin + (profile.wary ?? 0) * Math.max(0, 1 - usual / STYLES[0].weight);
}

function searchCommand(game, seat, profile) {
    let list;
    if (game.phase === 'bid') {
        const range = game.bidRange(seat);
        list = [{ type: 'pass' }];
        if (range) RAISES.filter(n => range.min + n <= range.max).forEach(n => list.push({ type: 'bid', amount: range.min + n }));
    } else {
        list = game.players[seat].hand.map(card => ({ type: 'sell', card }));
    }
    if (list.length < 2) return list[0];
    let plain = -1;
    if (game.phase === 'bid') {
        // 競りは、試し打ちをしない決め方の手も候補に入れる
        const move = decideBid(createGameView(game, seat, { since: game.logTotal, events: false }), () => 0.5, profile);
        plain = list.findIndex(c => c.type === move.type && c.amount === move.amount);
        if (plain < 0) plain = list.push(move) - 1;
    }
    // 乱数の種は、見えている情報から作る
    const seeds = createRandom(hashSeed(`${seat}|${game.phase}|${game.round}|${game.turn}|${game.high}|${game.players.map(p => `${p.coins}:${p.hand}`).join('/')}`));
    const totals = list.map(() => 0);
    const weights = game.phase === 'bid' ? readStyles(game) : null;
    const sales = game.phase === 'sell' ? readSellers(game) : null;
    let steps = 0;
    let rounds = 0;
    for (let k = 0; k < profile.samples && steps < profile.budget; k++) {
        rounds++;
        const seed = Math.floor(seeds() * 2 ** 32);
        // 相手の競り方は、回ごとに、見立ての割合で決める（どの候補も同じ）
        const pick = createRandom(seed ^ 0x5bd1e995);
        const styles = game.phase === 'bid' ? weights.map((w, id) => (id === seat ? null : sampleStyle(STYLES, w, pick))) : null;
        const sellers = sales?.map((w, id) => (id === seat ? null : sampleStyle(SELLERS, w, pick)));
        list.forEach((command, i) => {
            // どの候補も、同じ配り・同じ乱数で比べる
            const random = createRandom(seed);
            const copy = imagine(game, random);
            steps += playOut(copy, seat, command, random, styles, sellers);
            const results = copy.results();
            const rival = Math.max(...results.filter(r => r.seat !== seat).map(r => r.score));
            totals[i] += results[seat].score - rival + (copy.winners[0] === seat ? profile.win : 0);
        });
    }
    const best = totals.indexOf(Math.max(...totals));
    return list[plain >= 0 && totals[best] - totals[plain] <= marginOf(profile, weights, seat) * rounds ? plain : best];
}

// ---- 判断 ----

// 打てる手からでたらめに選ぶ（競りは、降りるか、上げられる額のどれか）
function randomCommand(view, random) {
    if (view.phase === 'bid') {
        const range = view.options?.range;
        if (!range || random() < 0.5) return { type: 'pass' };
        return { type: 'bid', amount: range.min + Math.floor(random() * (range.max - range.min + 1)) };
    }
    const hand = view.players[view.you].hand;
    return { type: 'sell', card: hand[Math.floor(random() * hand.length)] };
}

// 物件の値打ち（売りでもらえそうな小切手の額）
export const worth = (card) => (card - 1) / 29 * 15;

export function decideBid(view, random, profile = PROFILES.normal) {
    const range = view.options?.range;
    if (!range) return { type: 'pass' };
    const open = view.market.filter(m => m.takenBy === null).map(m => m.card);
    if (profile.random) return random() < 0.5 ? { type: 'pass' } : { type: 'bid', amount: range.min };
    // 上げてまで欲しい額：一番高い物件と、降りれば取れる一番安い物件の値打ちの差
    const limit = (worth(open.at(-1)) - worth(open[0])) * profile.greed + (random() * 2 - 1) * profile.noise;
    if (range.min > limit) return { type: 'pass' };
    // ときどき、少し多めに上げて相手を降ろしにかかる
    const extra = random() < profile.jump ? 1 + Math.floor(random() * 2) : 0;
    const amount = Math.min(range.max, Math.max(range.min, Math.min(range.min + extra, Math.floor(limit))));
    return { type: 'bid', amount };
}

// 残りの小切手の平均（まだ見ていない小切手。除いたカードも含む）
function meanUnseenCheck(view) {
    const pool = [...CHECKS];
    [...view.checkMarket, ...view.players.flatMap(p => p.checks)].forEach(c => pool.splice(pool.indexOf(c), 1));
    return pool.length > 0 ? pool.reduce((s, c) => s + c, 0) / pool.length : 0;
}

export function decideSale(view, random, profile = PROFILES.normal) {
    const me = view.players[view.you];
    const hand = me.hand;
    if (profile.random || hand.length === 1) return { type: 'sell', card: hand[Math.floor(random() * hand.length)] };
    const checks = view.checkMarket; // 大きい順
    const others = view.players.filter(p => p.id !== view.you);
    const allLeft = view.players.flatMap(p => p.hand);
    const mean = meanUnseenCheck(view);
    const scored = hand.map(card => {
        // ほかの人がこの物件より高いものを出す見込みの数 → もらえそうな小切手
        const above = others.reduce((sum, p) => sum + p.hand.filter(c => c > card).length / p.hand.length, 0);
        const index = Math.min(checks.length - 1, above);
        const low = Math.floor(index);
        const now = checks[low] + (checks[Math.min(checks.length - 1, low + 1)] - checks[low]) * (index - low);
        // 後に残したときの値打ち：残りの物件の中での順位 × 小切手の平均の2倍
        const share = allLeft.filter(c => c < card).length / Math.max(1, allLeft.length - 1);
        const later = share * mean * 2;
        return { card, value: now - later + (random() * 2 - 1) * profile.sellNoise };
    }).sort((a, b) => b.value - a.value);
    if (random() < profile.careless) return { type: 'sell', card: scored[1].card };
    return { type: 'sell', card: scored[0].card };
}

// ヒント：人が操作する番に、CPU（つよい）が選ぶ手を返す。その席から分かる情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
