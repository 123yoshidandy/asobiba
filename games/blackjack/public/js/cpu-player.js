/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（シューの中身はのぞかない。のぞけるのは、見えている札だけ）
 * - ゲームの乱数は使わない。ベットの揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - やさしい（easy）：17 になるまでヒットするだけ（ディーラーと同じ）。ダブル・スプリットはしない。ベットは、額をでたらめに選ぶ
 * - ふつう（normal）：基本戦略の簡易版。ダブルは 11 だけ、スプリットは A と 8 だけ。ソフトは 18 からスタンド。ベットは 50 で一定
 * - つよい（strong）：基本戦略表（ハード・ソフト・ペア。ダブルもスプリットも）どおりに選ぶ（ヒントにも使う）。ベットは 50 で一定
 * - 親の札が表向きのときは、ディーラーの2枚の合計から決める（つよい・ヒントは期待値を計算、ふつうは簡単な決まり）
 * - 親が2人のとき：つよい・ヒントは、2人の親の最後の合計の出やすさを、賭けの重みで混ぜて期待値を計算する。
 *   ふつうは、強く見えるほうの親に合わせて簡易版で選ぶ
 * - スパニッシュ21：つよい・ヒントは、48枚の組の出やすさと枚数の配当で期待値を計算する。ふつうは簡単な決まり
 *   基本戦略は、見せ札と自分の手から、長い目で見て損の少ない手を決めた表。ベットの額を変えても有利にはならないので、額は一定
 */

import { cardValue, handValue, isNatural, MIN_BET, MAX_BET } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { strategy: 'dealer', bets: [10, 20, 30, 50, 100] },
    normal: { strategy: 'simple' },
    strong: { strategy: 'basic' },
    random: { random: true }  // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// CPU のベット（やさしい以外は一定）
export const CPU_BET = 50;

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(seed, moves, seat) {
    let h = (seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ moves, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// ---- 基本戦略 ----
// 見せ札 up（2〜11。A は 11）と、自分の手から選ぶ。ダブルできないときは、ヒット（ソフト18は、スタンド）にする

const upValue = (card) => cardValue(card);

// ペアを分けるか（p：ペアの数え方。A は 11、10・J・Q・K は 10）
function shouldSplit(p, d) {
    switch (p) {
    case 11: case 8: return true;
    case 9: return (d >= 2 && d <= 6) || d === 8 || d === 9;
    case 7: return d <= 7;
    case 6: return d <= 6;
    case 4: return d === 5 || d === 6;
    case 3: case 2: return d <= 7;
    default: return false; // 10・5
    }
}

function softPlay(total, d, canDouble) {
    if (total >= 19) return 'stand';
    const dbl = (low, high) => (d >= low && d <= high && canDouble ? 'double' : null);
    if (total === 18) return dbl(3, 6) ?? (d <= 8 ? 'stand' : 'hit');
    if (total === 17) return dbl(3, 6) ?? 'hit';
    if (total === 15 || total === 16) return dbl(4, 6) ?? 'hit';
    return dbl(5, 6) ?? 'hit';
}

function hardPlay(total, d, canDouble, soft17) {
    if (total >= 17) return 'stand';
    if (total >= 13) return d <= 6 ? 'stand' : 'hit';
    if (total === 12) return d >= 4 && d <= 6 ? 'stand' : 'hit';
    if (total === 11) return canDouble && (d <= 10 || soft17 === 'hit') ? 'double' : 'hit';
    if (total === 10) return canDouble && d <= 9 ? 'double' : 'hit';
    if (total === 9) return canDouble && d >= 3 && d <= 6 ? 'double' : 'hit';
    return 'hit';
}

// 基本戦略表。cards：手の札、up：ディーラーの見せ札、canDouble・canSplit：今できるか
export function basicStrategy({ cards, up, canDouble = false, canSplit = false, soft17 = 'stand' }) {
    const d = upValue(up);
    const { total, soft } = handValue(cards);
    if (canSplit && cards.length === 2 && cardValue(cards[0]) === cardValue(cards[1]) && shouldSplit(cardValue(cards[0]), d)) return 'split';
    return soft ? softPlay(total, d, canDouble) : hardPlay(total, d, canDouble, soft17);
}

// 簡易版：ダブルは 11 だけ、スプリットは A と 8 だけ。12〜16 は見せ札が 2〜6 ならスタンド、ソフトは 18 からスタンド
export function simpleStrategy({ cards, up, canDouble = false, canSplit = false }) {
    const d = upValue(up);
    const { total, soft } = handValue(cards);
    if (canSplit && cards.length === 2 && cards[0][0] === cards[1][0] && (cards[0][0] === 'A' || cards[0][0] === '8')) return 'split';
    if (!soft && total === 11 && canDouble) return 'double';
    if (soft) return total >= 18 ? 'stand' : 'hit';
    if (total >= 17) return 'stand';
    if (total >= 12) return d <= 6 ? 'stand' : 'hit';
    return 'hit';
}

// やさしい：ディーラーと同じ（ソフトも含めて 17 以上でスタンド）
export function dealerStrategy({ cards }) {
    return handValue(cards).total >= 17 ? 'stand' : 'hit';
}

const STRATEGIES = { basic: basicStrategy, simple: simpleStrategy, dealer: dealerStrategy };

// ---- 親の札を表向き（同じ合計はディーラーの勝ち・ブラックジャックは等倍） ----

// 1枚の数え方ごとの出やすさ（山は無限にあるものとして考える）。A は 11
const DRAWS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(v => [v, (v === 10 ? 4 : 1) / 13]);
const addValue = (total, soft, v) => {
    let t = total + v;
    let aces = (soft ? 1 : 0) + (v === 11 ? 1 : 0);
    while (t > 21 && aces > 0) { t -= 10; aces--; }
    return [t, aces > 0];
};
const memo = new Map();
const cached = (key, make) => {
    if (!memo.has(key)) memo.set(key, make());
    return memo.get(key);
};

// スパニッシュ21 の組（10 の札がないので、10 と数える札は3枚ずつ）
const SPANISH_DRAWS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(v => [v, (v === 10 ? 3 : 1) / 12]);

// ディーラーが最後に持つ合計の出やすさ（Map。バストは 22）
function dealerEnd(total, soft, soft17, draws = DRAWS) {
    return cached(`d${total},${soft},${soft17},${draws === SPANISH_DRAWS}`, () => {
        if (total > 21) return new Map([[22, 1]]);
        if (!(total < 17 || (total === 17 && soft && soft17 === 'hit'))) return new Map([[total, 1]]);
        const result = new Map();
        for (const [v, p] of draws) {
            for (const [end, q] of dealerEnd(...addValue(total, soft, v), soft17, draws)) result.set(end, (result.get(end) ?? 0) + p * q);
        }
        return result;
    });
}

// 期待値（賭け金を1として）。d：ディーラーの今の [合計, ソフトか]
function standValue(total, d, soft17) {
    let value = 0;
    for (const [end, p] of dealerEnd(d[0], d[1], soft17)) value += end > 21 || total > end ? p : -p;
    return value;
}
function hitValue(total, soft, d, soft17) {
    return cached(`h${total},${soft},${d},${soft17}`, () => DRAWS.reduce((sum, [v, p]) => {
        const [t, s] = addValue(total, soft, v);
        if (t > 21) return sum - p;
        if (t === 21) return sum + p * standValue(t, d, soft17);
        return sum + p * Math.max(standValue(t, d, soft17), hitValue(t, s, d, soft17));
    }, 0));
}
function doubleValue(total, soft, d, soft17) {
    return 2 * DRAWS.reduce((sum, [v, p]) => {
        const [t] = addValue(total, soft, v);
        return sum + p * (t > 21 ? -1 : standValue(t, d, soft17));
    }, 0);
}
// 分けた2つの手の期待値（分け直しはできない。分けたエースは1枚だけ）
function splitValue(v, d, soft17) {
    return 2 * DRAWS.reduce((sum, [w, p]) => {
        const [t, s] = addValue(v, v === 11, w);
        const stand = standValue(t, d, soft17);
        if (v === 11 || t === 21) return sum + p * stand;
        const double = !s && t >= 9 && t <= 11 ? doubleValue(t, s, d, soft17) : -Infinity;
        return sum + p * Math.max(stand, hitValue(t, s, d, soft17), double);
    }, 0);
}

// 親の札が2枚とも見えるときの、期待値がいちばん高い手
export function exposedStrategy({ cards, dealer, canDouble = false, canSplit = false, soft17 = 'stand' }) {
    const { total: dt, soft: ds } = handValue(dealer);
    const d = [dt, ds];
    const { total, soft } = handValue(cards);
    const values = [['stand', standValue(total, d, soft17)], ['hit', hitValue(total, soft, d, soft17)]];
    if (canDouble) values.push(['double', doubleValue(total, soft, d, soft17)]);
    if (canSplit) values.push(['split', splitValue(cardValue(cards[0]), d, soft17)]);
    return values.reduce((best, item) => (item[1] > best[1] ? item : best))[0];
}

// 簡易版：ディーラーがもう引かないなら、超えるまで引く。引きそうな低い合計（12〜16）なら、12 で止めて待つ
export function simpleExposedStrategy({ cards, dealer, canDouble = false, canSplit = false }) {
    const d = handValue(dealer);
    const { total, soft } = handValue(cards);
    if (canSplit && cards.length === 2 && cards[0][0] === cards[1][0] && (cards[0][0] === 'A' || cards[0][0] === '8')) return 'split';
    if (!soft && total === 11 && canDouble) return 'double';
    if (d.total >= 17) return total > d.total ? 'stand' : 'hit';
    if (soft) return total >= 18 ? 'stand' : 'hit';
    return total >= (!d.soft && d.total >= 12 ? 12 : 17) ? 'stand' : 'hit';
}

const EXPOSED_STRATEGIES = { basic: exposedStrategy, simple: simpleExposedStrategy, dealer: dealerStrategy };

// ---- 親が2人 ----
// 伏せ札があるとき：見せ札 up から始まる、親の最後の合計の出やすさ（ブラックジャックは、のぞいたあとなので除く）
function holeEnd(up, soft17, draws = DRAWS) {
    return cached(`u${up},${soft17},${draws === SPANISH_DRAWS}`, () => {
        const holes = draws.filter(([v]) => up + v !== 21);
        const sum = holes.reduce((s, [, p]) => s + p, 0);
        const result = new Map();
        for (const [v, p] of holes) {
            for (const [end, q] of dealerEnd(...addValue(up, up === 11, v), soft17, draws)) result.set(end, (result.get(end) ?? 0) + (p / sum) * q);
        }
        return result;
    });
}

const isOpenDealer = (cards) => !(cards.every(Boolean) && isNatural({ cards }));

// dealers：[{ cards（見えない札は null）, bet }]。期待値がいちばん高い手
export function twoDealerStrategy({ cards, dealers, canDouble = false, canSplit = false, soft17 = 'stand', exposed = false }) {
    const mix = new Map();
    let weight = 0;
    for (const dealer of dealers) {
        if (!isOpenDealer(dealer.cards) || !(dealer.bet > 0)) continue; // ブラックジャックの親は、どの手でも同じ
        const known = dealer.cards.every(Boolean) && handValue(dealer.cards);
        const ends = known ? dealerEnd(known.total, known.soft, soft17) : holeEnd(cardValue(dealer.cards[0]), soft17);
        for (const [end, p] of ends) mix.set(end, (mix.get(end) ?? 0) + dealer.bet * p);
        weight += dealer.bet;
    }
    const tie = exposed ? -1 : 0;
    const stand = (total) => {
        if (total > 21) return -1;
        let value = 0;
        for (const [end, p] of mix) value += (end > 21 || total > end ? 1 : total < end ? -1 : tie) * p;
        return value / (weight || 1);
    };
    const hits = new Map();
    const hit = (total, soft) => {
        const key = total * 2 + (soft ? 1 : 0);
        if (!hits.has(key)) {
            hits.set(key, DRAWS.reduce((sum, [v, p]) => {
                const [t, s] = addValue(total, soft, v);
                if (t > 21) return sum - p;
                return sum + p * (t === 21 ? stand(t) : Math.max(stand(t), hit(t, s)));
            }, 0));
        }
        return hits.get(key);
    };
    const double = (total, soft) => 2 * DRAWS.reduce((sum, [v, p]) => sum + p * stand(addValue(total, soft, v)[0]), 0);
    const split = (v) => 2 * DRAWS.reduce((sum, [w, p]) => {
        const [t, s] = addValue(v, v === 11, w);
        if (v === 11 || t === 21) return sum + p * stand(t);
        const canDbl = !exposed || (!s && t >= 9 && t <= 11);
        return sum + p * Math.max(stand(t), hit(t, s), canDbl ? double(t, s) : -Infinity);
    }, 0);
    const { total, soft } = handValue(cards);
    const values = [['stand', stand(total)], ['hit', hit(total, soft)]];
    if (canDouble) values.push(['double', double(total, soft)]);
    if (canSplit) values.push(['split', split(cardValue(cards[0]))]);
    return values.reduce((best, item) => (item[1] > best[1] ? item : best))[0];
}

// ---- スパニッシュ21 ----

// 枚数で変わる 21 の払い（6-7-8・7-7-7 は、まれなので数えない）
const spanishPays = (n) => (n >= 7 ? 3 : n === 6 ? 2 : n === 5 ? 1.5 : 1);

// dealers：[{ cards（伏せ札は null）, bet }]。期待値がいちばん高い手（親が1人でも2人でも）
export function spanishStrategy({ cards, dealers, canDouble = false, canSplit = false, soft17 = 'stand' }) {
    const mix = new Map();
    let weight = 0;
    for (const dealer of dealers) {
        if (!isOpenDealer(dealer.cards) || !(dealer.bet > 0)) continue;
        const ends = holeEnd(cardValue(dealer.cards[0]), soft17, SPANISH_DRAWS);
        for (const [end, p] of ends) mix.set(end, (mix.get(end) ?? 0) + dealer.bet * p);
        weight += dealer.bet;
    }
    // n：手の枚数。21 は必ず勝ち
    const stand = (total, n) => {
        if (total > 21) return -1;
        if (total === 21) return spanishPays(n);
        let value = 0;
        for (const [end, p] of mix) value += (end > 21 || total > end ? 1 : total < end ? -1 : 0) * p;
        return value / (weight || 1);
    };
    const hits = new Map();
    const hit = (total, soft, n) => {
        const key = `${total},${soft},${Math.min(n, 7)}`;
        if (!hits.has(key)) {
            hits.set(key, SPANISH_DRAWS.reduce((sum, [v, p]) => {
                const [t, s] = addValue(total, soft, v);
                if (t > 21) return sum - p;
                return sum + p * (t === 21 ? stand(t, n + 1) : Math.max(stand(t, n + 1), hit(t, s, n + 1)));
            }, 0));
        }
        return hits.get(key);
    };
    // ダブルした手には、特別な配当がない
    const double = (total, soft) => 2 * SPANISH_DRAWS.reduce((sum, [v, p]) => {
        const [t] = addValue(total, soft, v);
        return sum + p * (t === 21 ? 1 : stand(t, 0));
    }, 0);
    const split = (v) => 2 * SPANISH_DRAWS.reduce((sum, [w, p]) => {
        const [t, s] = addValue(v, v === 11, w);
        if (v === 11 || t === 21) return sum + p * stand(t, 2);
        return sum + p * Math.max(stand(t, 2), hit(t, s, 2), double(t, s));
    }, 0);
    const { total, soft } = handValue(cards);
    const values = [['stand', stand(total, cards.length)], ['hit', hit(total, soft, cards.length)]];
    if (canDouble) values.push(['double', double(total, soft)]);
    if (canSplit) values.push(['split', split(cardValue(cards[0]))]);
    return values.reduce((best, item) => (item[1] > best[1] ? item : best))[0];
}

// 簡易版：10 の札が少ないので、12 と、親が 7 以上のソフト18は引く
export function simpleSpanishStrategy({ cards, up, canDouble = false, canSplit = false }) {
    const d = upValue(up);
    const { total, soft } = handValue(cards);
    if (canSplit && cards.length === 2 && cards[0][0] === cards[1][0] && (cards[0][0] === 'A' || cards[0][0] === '8')) return 'split';
    if (!soft && total === 11 && canDouble) return 'double';
    if (soft) return total >= 19 || (total === 18 && d <= 8) ? 'stand' : 'hit';
    if (total >= 17) return 'stand';
    return total >= 13 && d <= 6 ? 'stand' : 'hit';
}

// ふつう・やさしいは、強く見えるほうの親に合わせる
function harderDealer(dealers, exposed) {
    const open = dealers.filter(d => isOpenDealer(d.cards));
    const rank = (d) => {
        if (!exposed) return upValue(d.cards[0]);
        const { total } = handValue(d.cards);
        return total >= 17 ? total + 20 : total >= 12 ? 0 : total; // 12〜16 は、超えやすいので弱い
    };
    return (open.length ? open : dealers).reduce((best, d) => (rank(d) > rank(best) ? d : best)).cards;
}

function twoDealerAction(view, strategy, hand) {
    const { legal, rules } = view;
    const dealers = [{ cards: view.dealer.cards, bet: hand.bet }, { cards: view.dealer2.cards, bet: hand.bet2 }];
    const input = { cards: hand.cards, canDouble: legal.double, canSplit: legal.split, soft17: rules.soft17, exposed: !!rules.exposed };
    if (strategy === 'basic') return (rules.spanish ? spanishStrategy : twoDealerStrategy)({ ...input, dealers });
    const dealer = harderDealer(dealers, rules.exposed);
    return strategiesFor(rules)[strategy]({ ...input, up: dealer[0], dealer });
}

// ルールごとの、1人の親に対する戦略
function strategiesFor(rules) {
    if (rules.exposed) return EXPOSED_STRATEGIES;
    if (!rules.spanish) return STRATEGIES;
    const basic = (input) => spanishStrategy({ ...input, dealers: [{ cards: [input.up, null], bet: 1 }] });
    return { basic, simple: simpleSpanishStrategy, dealer: dealerStrategy };
}

// ---- ビューから決める ----

// ベットの額（legal.bet の範囲に収める）
function chooseBet(profile, me, range, random) {
    let amount;
    if (profile.random) amount = range.min + Math.floor(random() * (range.max - range.min + 1));
    else if (profile.bets) amount = profile.bets[Math.floor(random() * profile.bets.length)];
    else amount = CPU_BET;
    return Math.max(range.min, Math.min(range.max, amount));
}

// 親2の額（親1の額 first を引いた手持ちに収める）
const secondBet = (amount, range, chips, first) => Math.max(range.min2, Math.min(amount, MAX_BET, chips - first));

function betCommand(range, chips, first, second) {
    const amount = Math.max(range.min, Math.min(range.max, first));
    return range.two ? { type: 'bet', amount, amount2: secondBet(second, range, chips, amount) } : { type: 'bet', amount };
}

function randomAction(legal, random) {
    const options = ['hit', 'stand', ...(legal.double ? ['double'] : []), ...(legal.split ? ['split'] : [])];
    return options[Math.floor(random() * options.length)];
}

// 今いちばん上の手を、戦略で選ぶ
function playCommand(view, strategy, random) {
    const { legal } = view;
    const me = view.players[view.you];
    const hand = me.hands.find(h => !h.done);
    if (!hand) return null;
    if (view.rules.dealers === 2) return { type: random ? randomAction(legal, random) : twoDealerAction(view, strategy, hand) };
    const action = random
        ? randomAction(legal, random)
        : strategiesFor(view.rules)[strategy]({ cards: hand.cards, up: view.dealer.cards[0], dealer: view.dealer.cards, canDouble: legal.double, canSplit: legal.split, soft17: view.rules.soft17 });
    return { type: action };
}

export function decide(view, random, profile = PROFILES.normal) {
    const { legal } = view;
    if (view.you === null || view.phase === 'end') return null;
    const me = view.players[view.you];
    if (legal.bet) {
        const first = chooseBet(profile, me, legal.bet, random);
        return betCommand(legal.bet, me.chips, first, legal.bet.two ? chooseBet(profile, me, legal.bet, random) : 0);
    }
    if (legal.next) return { type: 'next' };
    if (legal.hit) return playCommand(view, profile.strategy, profile.random ? random : null);
    return null;
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    return decide(view, cpuRandom(game.options.seed, game.commands.length, seat), profile);
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手を試す（必ず前に進める）
export function runCpuStep(game, seat, profile, t) {
    if (!game.needsAction(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command, t)) return true;
    const legal = game.legalFor(seat);
    if (legal.bet) return game.applyCommand(seat, betCommand(legal.bet, game.players[seat].chips, legal.bet.min, legal.bet.min2), t);
    if (legal.next) return game.applyCommand(seat, { type: 'next' }, t);
    return game.applyCommand(seat, { type: 'stand' }, t);
}

// ---- ヒント ----

// ベットのおすすめ：手持ちの5%ほど（10 きざみ）。基本戦略では、額を変えても有利にはならない
export function hintBet(range, chips) {
    const guess = Math.round(chips * 0.05 / 10) * 10;
    return Math.max(range.min, Math.min(range.max, Math.min(MAX_BET, guess)));
}

// 基本戦略ではこの手（見えている札だけから決める。オンライン対戦でも使える）
export function suggestFromView(view) {
    if (view.you === null || view.phase === 'end') return null;
    const { legal } = view;
    const me = view.players[view.you];
    if (legal.bet) {
        const guess = hintBet(legal.bet, me.chips);
        if (!legal.bet.two) return { type: 'bet', amount: guess };
        const half = Math.max(MIN_BET, Math.round(guess / 20) * 10); // 2人の親に分ける
        return betCommand(legal.bet, me.chips, half, half);
    }
    if (legal.next) return { type: 'next' };
    if (legal.hit) return playCommand(view, 'basic', null);
    return null;
}

export function suggest(game, seat) {
    if (!game.needsAction(seat)) return null;
    return suggestFromView(createGameView(game, seat, { since: game.logTotal, events: false }));
}
