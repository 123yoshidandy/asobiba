/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札や山札はのぞかない。取られて消えた札は、みんなが見ているので使う）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - easy（やさしい）は、ほとんどでたらめに選び、15% だけふつうの決め方で選ぶ
 * - normal（ふつう）は、取る札の「価値」（A・大カシノ・小カシノ・スペード）を足した得点で選ぶ。取れないときは、一番価値の低い札を置く。
 *   組は作らない。相手の取り返しや、見えていない札は考えない。選びに少し揺れがあり、ときどき（3割）でたらめに選ぶ
 * - strong（つよい）は、見えていない札（山札と相手の手札）の分布から、相手がこの場を取れる確率を数え、
 *   取る札の得点の期待値から、相手に取られる損を引いて選ぶ。次の番に取れる形（組）を作る手も評価する（誤りがない。ヒントにも使う）
 */

import { DECK, BIG_CASSINO, LITTLE_CASSINO, valueOf, isSpade, isAce, isBuildId, captureGroups, legalMoves } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { simple: true, noise: 0.25, blunder: 0.3 },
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
    return { type: 'play', card: move.card, action: move.action, take: [...move.take] };
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手（置く）を試す（必ず前に進める）
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    const move = game.legalFor(seat).find(m => m.action === 'trail') ?? game.legalFor(seat)[0];
    return game.applyCommand(seat, { type: 'play', card: move.card, action: move.action, take: move.take });
}

// ---- 札の価値（点の期待値のめやす）----

export const WEIGHTS = {
    card: 0.12,    // 札1枚（札の枚数で3点を争う）
    spade: 0.07,   // スペード1枚の上乗せ（スペードの枚数で1点を争う）
    ace: 1,        // A（1枚1点）
    big: 2,        // 大カシノ（ダイヤの10。2点）
    little: 1,     // 小カシノ（スペードの2。1点）
    risk: 0.65,    // 置いた・残した札を相手に取られる損（取られる確率 × 札の価値 × この値）
    more: 0.3,     // 相手が取れる手が複数あるときの、2番目以降の重み
    setup: 0.55,   // 次の自分の番に取れる形にする（相手に動かされなければ）
    decay: 0.75,   // 次の人より後の人が、場を取れる確率の割引
    endgame: 0.5   // 山札が尽きたあと、場に残る札を最後に取る人になりやすい分
};

const worth = (card) => WEIGHTS.card + (isSpade(card) ? WEIGHTS.spade : 0) + (isAce(card) ? WEIGHTS.ace : 0)
    + (card === BIG_CASSINO ? WEIGHTS.big : 0) + (card === LITTLE_CASSINO ? WEIGHTS.little : 0);
const worthOf = (cards) => cards.reduce((s, c) => s + worth(c), 0);

// ふつうの CPU が使う価値（組の札などの先読みはしない）
const simpleWorth = (card) => 1 + (isSpade(card) ? 0.5 : 0) + (isAce(card) ? 3 : 0) + (card === BIG_CASSINO ? 8 : 0) + (card === LITTLE_CASSINO ? 4 : 0);

// take の id を、札の一覧に直す（組は、組の札すべて）
const cardsOf = (ids, builds) => ids.flatMap(id => (isBuildId(id) ? builds.find(b => b.id === id).cards : [id]));

// ---- ふつう：取る札の価値で選ぶ ----

function normalValue(view, move) {
    if (move.action === 'trail') return -simpleWorth(move.card);
    const flat = cardsOf(move.take, view.builds);
    return [move.card, ...flat].reduce((s, c) => s + simpleWorth(c), 0) + flat.length * 0.3;
}

// ---- つよい：取る価値から、相手に取られる損を引く ----

// 見えていない札（山札と相手の手札）：全部の札から、自分の手札・場・組・取られて消えた札を除く
const unseenCards = (view) => {
    const known = new Set([...view.hand, ...view.table, ...view.builds.flatMap(b => b.cards), ...view.gone]);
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

// 値 v の札を出して取れる、一番よい取り方の価値（取る札の価値の合計）。取れなければ 0
function bestGain(v, loose, builds) {
    const groups = captureGroups(v, loose, builds).slice(0, 40).map(g => ({ ids: g, worth: worthOf(cardsOf(g, builds)) }));
    if (groups.length === 0) return 0;
    let best = 0;
    let nodes = 0;
    const walk = (index, used, total) => {
        if (total > best) best = total;
        for (let i = index; i < groups.length && nodes++ < 1500; i++) {
            if (groups[i].ids.some(id => used.has(id))) continue;
            walk(i + 1, new Set([...used, ...groups[i].ids]), total + groups[i].worth);
        }
    };
    walk(0, new Set(), 0);
    return best;
}

// 手を打ったあとの場（バラの札・組）
function afterMove(view, move) {
    const taken = new Set(move.take);
    const loose = view.table.filter(c => !taken.has(c));
    const builds = view.builds.filter(b => !taken.has(b.id));
    if (move.action === 'trail') loose.push(move.card);
    if (move.action === 'build') {
        const value = valueOf(move.card) + move.take.reduce((s, id) => s + (isBuildId(id) ? view.builds.find(b => b.id === id).value : valueOf(id)), 0);
        builds.push({ id: 'new', cards: [move.card, ...cardsOf(move.take, view.builds)], value, owner: view.you });
    }
    return { loose, builds };
}

function strongValue(view, move, ctx) {
    const { loose, builds } = afterMove(view, move);
    const leftCards = [...loose, ...builds.flatMap(b => b.cards)];
    const flat = move.action === 'capture' ? cardsOf(move.take, view.builds) : [];
    const gained = move.action === 'capture' ? worthOf([move.card, ...flat]) : 0;

    // 最後の1手：場に残る札は、最後に取った人のものになる
    if (ctx.last) {
        if (move.action === 'capture') return gained + worthOf(leftCards);
        if (view.lastCapturer === null) return 0;
        return (view.lastCapturer === view.you ? 1 : -1) * worthOf([...leftCards]);
    }

    let v = gained;
    // 山札が尽きたあとは、場に残る札を最後に取る人のものになる。今取れば、自分が最後に取った人になりやすい
    if (view.deckCount === 0 && move.action === 'capture' && leftCards.length > 0) v += worthOf(leftCards) * WEIGHTS.endgame;
    if (leftCards.length === 0) return v;

    // 相手が次に取れる確率と、取れたときの得
    const U = ctx.unseen.length;
    const chance = (k) => 1 - ctx.opponents.reduce((miss, count, i) => miss * (1 - hitChance(U, k, Math.min(count, U)) * WEIGHTS.decay ** i), 1);
    const loss = [];
    const gain = {};
    for (const [value, k] of ctx.byValue) {
        gain[value] = bestGain(value, loose, builds);
        if (gain[value] > 0) loss.push(chance(k) * (gain[value] + WEIGHTS.card));
    }
    loss.sort((a, b) => b - a);
    const risk = (loss[0] ?? 0) + WEIGHTS.more * loss.slice(1).reduce((s, x) => s + x, 0);
    v -= risk * WEIGHTS.risk;

    // 次の自分の番に、残る手札で取れる形か（相手に動かされなければ）
    const rest = view.hand.filter(c => c !== move.card);
    let mine = 0;
    for (const h of new Set(rest.map(valueOf))) mine = Math.max(mine, bestGain(h, loose, builds));
    if (mine > 0) {
        let survive = 1;
        for (const [value, k] of ctx.byValue) if (gain[value] >= 0.25) survive *= 1 - chance(k) * 0.8;
        v += WEIGHTS.setup * mine * survive;
    }
    return v;
}

// 候補を減らす：強いCPUは、取るときは「同じ札で、もっと取れる手」がある手を省く
function maximalOnly(moves) {
    return moves.filter(m => m.action !== 'capture'
        || !moves.some(o => o !== m && o.action === 'capture' && o.card === m.card && o.take.length > m.take.length && m.take.every(id => o.take.includes(id))));
}

export function decideMove(view, random, profile = PROFILES.normal) {
    let legal = legalMoves(view.hand, view.table, view.builds, view.you);
    if (legal.length === 1) return legal[0];
    profile = resolve(profile, random);
    if (profile.random || random() < (profile.blunder ?? 0)) return legal[Math.floor(random() * legal.length)];
    let ctx = null;
    if (profile.simple) {
        legal = legal.filter(m => m.action !== 'build');
    } else {
        legal = maximalOnly(legal);
        const n = view.players.length;
        const unseen = unseenCards(view);
        const byValue = new Map();
        unseen.forEach(c => byValue.set(valueOf(c), (byValue.get(valueOf(c)) ?? 0) + 1));
        ctx = {
            unseen, byValue,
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
