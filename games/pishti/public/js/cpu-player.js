/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札や山札、場の伏せた札はのぞかない。みんなが表で見た札は、数えるのに使う）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - easy（やさしい）は、ほとんどでたらめに選び、15% だけふつうの決め方で選ぶ
 * - normal（ふつう）は、取れる札を取る。J は、場の点が大きいか、場が1枚のときだけ使う。取れないときは、点にならない札を置く。
 *   相手の取り返しや、見えていない札は考えない。選びに少し揺れがあり、ときどき（2割）でたらめに選ぶ
 * - strong（つよい）は、見えていない札（山札と相手の手札）の分布から、相手が次に場を取れる確率を数え、
 *   取る札の得点の期待値から、相手に取られる損を引いて選ぶ。場が1枚のときのピシュティも数える。
 *   J は温存し、点が大きい場や、ピシュティのときに使う（誤りがない。ヒントにも使う）
 */

import { DECK, POINTS, rankOf, isJack, cardPoints, captures, pishtiPoints, legalMoves } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { simple: true, noise: 0.3, blunder: 0.2 },
    strong: { simple: false, noise: 0, blunder: 0 },
    random: { random: true } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

// やさしいは、1手ごとに「でたらめ」か「ふつう」かを引く
const resolve = (profile, random) => (profile.sensible === undefined ? profile : random() < profile.sensible ? PROFILES.normal : PROFILES.random);

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logs.length, events: false });
    const random = cpuRandom(game, seat);
    const move = decideMove(view, random, profile);
    return { type: 'play', card: move.card };
}

// seat の CPU に1手打たせる。決めた手が断られたら、手札の最初の札を出す（必ず前に進める）
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    return game.applyCommand(seat, { type: 'play', card: game.legalFor(seat)[0].card });
}

// ---- ふつう：取れるなら取る ----

// ふつうの CPU が使う札の価値（点になる札ほど大きい）
const simpleWorth = (card) => 1 + cardPoints(card) * 1.5;

function normalValue(view, move) {
    const { card } = move;
    if (!captures(card, view.top)) {
        // 置く：点にならない札・ランクの数が多い札を残さず先に出す
        return -simpleWorth(card);
    }
    const haul = [...view.pileKnown, card].reduce((s, c) => s + simpleWorth(c), 0) + (view.pileCount - view.pileKnown.length);
    const pts = pishtiPoints(card, view.pileCount);
    // J で取るのは、場の価値が大きいか、ピシュティになるときだけ
    if (isJack(card) && rankOf(view.top) !== 'J' && pts === 0 && haul < 8) return -simpleWorth(card) - 0.5;
    return 20 + haul + pts;
}

// ---- つよい：取る価値から、相手に取られる損を引く ----

export const WEIGHTS = {
    card: 0.13,    // 札1枚（札の枚数で3点を争う）
    keepJack: 8,   // J を、取らずに手放す損（J は、あとで点の大きな場や、1枚の場を取るのに使える）
    useJack: 8,    // ランクが違うのに J で取る損
    risk: 0.85,    // 置いた札で、相手に場を取られる損（取られる確率 × 場の価値 × この値）
    setup: 0.5,    // 次の自分の番に、同じランクの札で場を取れる形にする（相手に動かされなければ）
    decay: 0.78,   // 次の人より後の人が、場を取れる確率の割引
    endgame: 0.6   // 山札が尽きたあと、最後に札を取る人になる分
};

const worth = (card) => WEIGHTS.card + cardPoints(card);
const worthOf = (cards) => cards.reduce((s, c) => s + worth(c), 0);

// 見えていない札（山札・相手の手札・場の伏せた札）：全部の札から、みんなが表で見た札と自分の手札を除く
const unseenCards = (view) => {
    const known = new Set([...view.played, ...view.hand]);
    return DECK.filter(c => !known.has(c));
};

// 見えていない札 U 枚から h 枚を引いて、「当たり」の札（k 枚）が1枚でも入っている確率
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

function strongValue(view, move, ctx) {
    const { card } = move;
    const hidden = view.pileCount - view.pileKnown.length;
    const pileWorth = worthOf(view.pileKnown) + hidden * ctx.avgWorth;

    // 最後の1手：場に残る札は、最後に取った人のものになる
    if (ctx.last && !captures(card, view.top)) {
        const rest = pileWorth + worth(card);
        if (view.lastCapturer === null) return 0;
        return (view.lastCapturer === view.you ? 1 : -1) * rest;
    }

    if (captures(card, view.top)) {
        let v = pileWorth + worth(card) + pishtiPoints(card, view.pileCount);
        if (isJack(card) && rankOf(view.top) !== 'J') v -= WEIGHTS.useJack;
        if (view.deckCount === 0) v += WEIGHTS.endgame;
        return v;
    }

    // 置く：相手が次に取れる確率と、取られたときの損
    const pileAfter = pileWorth + worth(card);
    const single = view.pileCount === 0; // 場が1枚になる（ピシュティを狙われる）
    const k = ctx.count(rankOf(card)) + (isJack(card) ? 0 : ctx.jacks);
    const U = ctx.unseen.length;
    const chanceOf = (kk) => 1 - ctx.opponents.reduce((miss, count, i) => miss * (1 - hitChance(U, kk, Math.min(count, U)) * WEIGHTS.decay ** i), 1);
    const chance = chanceOf(k);
    let loss = chance * pileAfter;
    if (single) {
        // 取られると、ピシュティ（J で取られれば20点）になる
        const byJack = isJack(card) ? chance : chanceOf(ctx.jacks);
        loss += byJack * POINTS.jackPishti + (chance - byJack) * POINTS.pishti;
    }
    let v = -loss * WEIGHTS.risk;
    if (isJack(card)) v -= WEIGHTS.keepJack; // J を、取らずに手放す損
    // 次の自分の番に、残る手札の同じランクで取れる形か（相手に動かされなければ）
    if (view.hand.some(c => c !== card && rankOf(c) === rankOf(card))) v += WEIGHTS.setup * pileAfter * (1 - chance);
    return v;
}

export function decideMove(view, random, profile = PROFILES.normal) {
    const legal = legalMoves(view.hand);
    if (legal.length === 1) return legal[0];
    profile = resolve(profile, random);
    if (profile.random || random() < (profile.blunder ?? 0)) return legal[Math.floor(random() * legal.length)];
    let ctx = null;
    if (!profile.simple) {
        const unseen = unseenCards(view);
        const n = view.players.length;
        ctx = {
            unseen,
            avgWorth: unseen.length > 0 ? worthOf(unseen) / unseen.length : 0,
            count: (rank) => unseen.filter(c => rankOf(c) === rank).length,
            jacks: unseen.filter(isJack).length,
            opponents: Array.from({ length: n - 1 }, (_, i) => view.players[(view.you + 1 + i) % n].count),
            last: view.deckCount === 0 && view.hand.length === 1 && view.players.every((p, i) => i === view.you || p.count === 0)
        };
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
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
