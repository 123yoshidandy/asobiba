/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札や山札はのぞかない。取られて消えた札は、みんなが見ているので使う）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - easy（やさしい）は、ほとんどでたらめに選び、15% だけふつうの決め方で選ぶ。始めたばかりの人のように、取れる札をときどき見落とす
 * - normal（ふつう）は、取る札の「価値」（スコパ・セッテベッロ・コイン・7・6）を足した得点で選ぶ。取れない札は一番価値の低いものを置く。
 *   相手の取り返しや、見えていない札は考えない。選びに少し揺れがあり、ときどき（3割）でたらめに選ぶ
 * - strong（つよい）は、見えていない札を何度も配り直し、手ごとにラウンドの終わりまで試し打ちして選ぶ（search.js）
 * - ヒントは、試し打ちをしない。見えていない札（山札と相手の手札）の分布から、相手がこの場を取れる確率を数え、
 *   取る札の得点の期待値から、相手に取られる損を引いて選ぶ
 * - スコポーネでは、味方（向かいの席）に取られるのは損に数えない。味方の手札は見ない
 */

import { DECK, SETTEBELLO, valueOf, suitOf, primeOf, isCoin, capturesFor } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { choose } from './search.js';

export const PROFILES = {
    easy: { sensible: 0.15, miss: 0.3 }, // sensible はふつうの決め方。残りはでたらめで、miss の割合で、取れる札を見落とす
    normal: { simple: true, noise: 2, blunder: 0.3 },
    // search：試し打ちの回数の合計・最初に全部の手に使う割合・残す手の数・読みの中の打ち方（揺れ・スコパを取る重み・
    // 場の合計を10以下にする損）・いちばん強い相手との点差の重み・勝ち負けの加点・手の見積もりを足す重み
    strong: { simple: false, noise: 0, blunder: 0, search: { rollouts: 8000, first: 0.4, keepers: 3, noise: 4, sweep: 6, open: 2, lead: 0.5, win: 2, prior: 0 } },
    hint: { simple: false, noise: 0, blunder: 0 }, // ヒントの決め方（試し打ちをしない。選べる強さではない）
    random: { random: true } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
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
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    const random = cpuRandom(game, seat);
    const move = decideMove(view, random, profile);
    return { type: 'play', card: move.card, take: [...move.take] };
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
    const move = game.legalFor(seat)[0];
    return game.applyCommand(seat, { type: 'play', card: move.card, take: move.take });
}

// ---- 札の価値 ----

// ふつうの CPU が使う、札ごとの価値
function simpleWorth(card) {
    if (card === SETTEBELLO) return 10;
    let w = 1;
    if (isCoin(card)) w += 2;
    if (card[0] === '7') w += 2;
    else if (card[0] === '6') w += 1;
    else if (card[0] === 'A') w += 0.5;
    return w;
}

// つよい CPU の評価の重み（点の期待値のめやす）
export const WEIGHTS = {
    card: 0.045,   // カード（枚数）の1枚ぶん
    coin: 0.12,    // コインの1枚ぶん
    prime: 0.025,  // プリミエラの値1ぶん（まだ持っていないスートは、基準の値から数える）
    scopa: 1,      // スコパを取る
    risk: 0.6,     // 置いた・残した札を相手に取られる損（取られる確率 × 札の価値 × この値）
    sweep: 1,      // 相手にスコパされる損（確率 × この値）
    setup: 0.5,    // 次の番に自分がスコパできる形にする
    decay: 0.7,    // 次の人より後の人が、場を取れる確率の割引
    endgame: 0.4   // 山札が尽きたあと、場に残る札を最後に取る人になりやすい分
};
const PRIME_BASE = 8;

// つよい CPU が使う、札を1枚取ったときの点の期待値のめやす（プリミエラは、今のそのスートの最高の札との差）
function strongWorth(card, best = {}) {
    let w = WEIGHTS.card;
    if (isCoin(card)) w += WEIGHTS.coin;
    if (card === SETTEBELLO) w += 1;
    const base = Math.max(PRIME_BASE, best[suitOf(card)] ?? 0);
    w += Math.max(0, primeOf(card) - base) * WEIGHTS.prime;
    return w;
}

// 自分の取った札から、スートごとの最高のプリミエラの値
const bestPrimes = (captured) => {
    const best = {};
    captured.forEach(c => { best[suitOf(c)] = Math.max(best[suitOf(c)] ?? 0, primeOf(c)); });
    return best;
};

// ---- 出す ----

const sameSet = (a, b) => a.length === b.length && a.every(c => b.includes(c));

// 最後の1手か（山札がなく、自分の手札が1枚で、ほかの人の手札がない）
const isLastPlay = (view) => view.deckCount === 0 && view.hand.length === 1 && view.players.every((p, i) => i === view.you || p.count === 0);

// ふつう：取る札の価値＋スコパ。置くときは、置く札の価値を引く
function normalValue(view, move) {
    const { card, take } = move;
    const after = view.table.filter(c => !take.includes(c));
    const last = isLastPlay(view);
    if (take.length > 0) {
        let v = [card, ...take].reduce((s, c) => s + simpleWorth(c), 0) + take.length * 0.5;
        if (after.length === 0 && !last) v += 8;
        
        return v;
    }
    return -simpleWorth(card);
}

// 見えていない札（山札と相手の手札）：全部の札から、自分の手札・場・取られて消えた札を除く
const unseenCards = (view) => {
    const known = new Set([...view.hand, ...view.table, ...view.gone]);
    return DECK.filter(c => !known.has(c));
};

// 見えていない札 unseen（U 枚）から h 枚を引いて、「当たり」の札（k 枚）が1枚でも入っている確率
function hitChance(U, k, h) {
    if (k <= 0 || h <= 0 || U <= 0) return 0;
    if (k >= U) return 1;
    let miss = 1;
    for (let i = 0; i < h; i++) {
        if (U - k - i <= 0) return 1;
        miss *= (U - k - i) / (U - i);
    }
    return 1 - miss;
}

// つよい：取る札の点の期待値から、相手に取られる損（スコパ・価値の高い札）を引く
function strongValue(view, move, ctx) {
    const { card, take } = move;
    const after = view.table.filter(c => !take.includes(c));
    const last = isLastPlay(view);
    const worth = (c) => strongWorth(c, ctx.best);
    const sum = (cards) => cards.reduce((s, c) => s + worth(c), 0);

    // 最後の1手：場に残る札は、最後に取った人のものになる
    if (last) {
        if (take.length > 0) return sum([card, ...take]) + sum(after);
        const mine = view.lastCapturer !== null && (view.lastCapturer === view.you || (view.scopone && view.lastCapturer % 2 === view.you % 2));
        return mine ? sum([...after, card]) : -sum([...after, card]);
    }

    let v = 0;
    if (take.length > 0) {
        v += sum([card, ...take]);
        if (after.length === 0) v += WEIGHTS.scopa;
        // 山札が尽きたあとの終盤は、場に残る札を最後に取る人のものになる。今取れば、自分が最後に取った人になりやすい
        if (view.deckCount === 0 && after.length > 0) v += sum(after) * WEIGHTS.endgame;
    }
    const left = take.length > 0 ? after : [...after, card];
    if (left.length === 0) return v;

    // 相手が次にこの場を取れる確率（見えていない札のうち、取れる札の数から）
    const U = ctx.unseen.length;
    // 次の人から順に、それぞれの手札で取れる確率。あとの人ほど、場が動くので割り引く
    const chance = (k) => 1 - ctx.opponents.reduce((miss, count, i) => miss * (1 - hitChance(U, k, Math.min(count, U)) * WEIGHTS.decay ** i), 1);
    let sweep = 0;
    const capturable = new Map(left.map(c => [c, 0]));
    ctx.unseen.forEach(u => {
        const options = capturesFor(u, left);
        if (options.some(o => sameSet(o, left))) sweep++;
        left.forEach(c => { if (options.some(o => o.includes(c))) capturable.set(c, capturable.get(c) + 1); });
    });
    v -= chance(sweep) * WEIGHTS.sweep;
    left.forEach(c => { v -= chance(capturable.get(c)) * worth(c) * WEIGHTS.risk; });
    // 次の自分の番に、残る手札で場を全部取れるなら、スコパの見込み（相手に場を動かされなければ）
    const rest = view.hand.filter(c => c !== card);
    if (WEIGHTS.setup && rest.some(c => capturesFor(c, left).some(o => sameSet(o, left)))) {
        const touched = [...capturable.values()].filter(n => n > 0).length;
        v += WEIGHTS.setup * (1 - chance(touched > 0 ? Math.max(...capturable.values()) : 0) * 0.8);
    }
    return v;
}

export function decideMove(view, random, profile = PROFILES.normal) {
    const legal = view.legal;
    if (legal.length === 1) return legal[0];
    // やさしい：始めたばかりの人のように、取れる札をときどき見落とす
    if (profile.miss !== undefined && random() < profile.sensible) profile = PROFILES.normal;
    if (profile.miss !== undefined) {
        const places = legal.filter(m => m.take.length === 0);
        const list = places.length && random() < profile.miss ? places : legal;
        return list[Math.floor(random() * list.length)];
    }
    if (profile.random || random() < (profile.blunder ?? 0)) return legal[Math.floor(random() * legal.length)];
    let ctx = null;
    if (!profile.simple) {
        const n = view.players.length;
        ctx = { unseen: unseenCards(view), best: bestPrimes(view.captured), opponents: Array.from({ length: n - 1 }, (_, i) => (view.scopone && i === 1 ? 0 : view.players[(view.you + 1 + i) % n].count)) };
    }
    if (profile.search) {
        const priors = legal.map(move => strongValue(view, move, ctx) * profile.search.prior);
        return legal[choose(view, priors, random, profile.search)];
    }
    let best = null;
    let bestValue = -Infinity;
    for (const move of legal) {
        const value = (profile.simple ? normalValue(view, move) : strongValue(view, move, ctx)) + (profile.noise ? random() * profile.noise : 0);
        if (value > bestValue) {
            bestValue = value;
            best = move;
        }
    }
    return best;
}

// ヒント：人が操作する番に、CPU（揺れのない設定）が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.hint);
}
