/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（相手の手札と山の中身はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - strong（つよい）：相手の手札と山を、見えていない札から何通りも配り直し、候補の手ごとに、その回の終わりまで試し打ちして選ぶ
 *   - こいこいか勝負かも、試し打ちで決める。残りの回が少ないほど、点の差より勝ち負けを重く見る
 *   - 試し打ちの平均に、役の見込みの点を足す：自分の役の見込み（できた役の点と、あと何枚かで重みを付けた点）から、相手の見込みを引いた差が、一番大きくなる手を選ぶ
 *     （自分が取れば相手の役がつぶれる札も、これで高くなる）
 *   - 場に置く札は、相手に取られたときの損が小さいもの（同じ月の残りが見えている札は安全）
 * - normal（ふつう）：札の種類の値打ち（光 > タネ・短冊 > カス）だけで選び、ときどきでたらめに選ぶ。こいこいは手札が多ければする
 * - easy（やさしい）：ほとんどでたらめに選び、15% だけふつうの決め方で選ぶ
 */

import { kindOf, monthOf, DECK } from './cards.js';
import { basePoints, finalPoints, HIKARI, RAIN, INOSHIKACHO, AKATAN, AOTAN, HANAMI, TSUKIMI, COUNT_NEED, DOUBLE_FROM } from './yaku.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { blunder: 0.22 },
    strong: { blunder: 0, search: true },
    random: { random: true } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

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
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    return decide(view, cpuRandom(game, seat), profile);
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
    return game.applyCommand(seat, game.legalFor(seat)[0]);
}

// ヒント：今のおすすめの操作（選んだ CPU の強さには左右されない）。操作する番でなければ null
export function suggest(game, seat) {
    if (!game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}

// ---- 役の見込み ----

const DRY = HIKARI.filter(id => id !== RAIN);
const SET_WEIGHT = [1, 0.45, 0.16, 0.05]; // 足りない枚数ごとの重み
const weight = (missing) => SET_WEIGHT[missing] ?? 0;
const KIND_VALUE = { hikari: 4, tane: 2, tan: 2, kasu: 1 };

// mine の札を持つ人の、役の見込みの点（theirs は相手が取った札。相手に取られた札を含む役はできない）
export function potential(mine, theirs, sake = true) {
    const has = new Set(mine);
    const lost = new Set(theirs);
    let total = 0;
    const sets = [[5, INOSHIKACHO], [5, AKATAN], [5, AOTAN], ...(sake ? [[5, HANAMI], [5, TSUKIMI]] : [])];
    for (const [points, cards] of sets) {
        if (cards.some(card => lost.has(card))) continue;
        total += points * weight(cards.filter(card => !has.has(card)).length);
    }
    // 光：三光（5点）、四光でさらに +3、柳があれば +2
    const dry = DRY.filter(card => has.has(card)).length;
    const free = DRY.filter(card => !lost.has(card)).length;
    if (free >= 3) total += 5 * weight(Math.max(0, 3 - dry));
    if (free >= 4) total += 3 * weight(4 - dry);
    if (has.has(RAIN) && free >= 3) total += 2 * weight(Math.max(0, 3 - dry));
    // 数の役：できていれば点、まだなら足りない枚数で重みを付ける
    for (const [kind, need] of Object.entries(COUNT_NEED)) {
        const count = mine.filter(card => kindOf(card) === kind).length;
        total += count >= need ? count - need + 1 : 0.6 ** (need - count);
    }
    return total;
}

// 自分の見込みから相手の見込みを引いた差
const edge = (mine, theirs, sake) => potential(mine, theirs, sake) - potential(theirs, mine, sake);

// ---- 手を選ぶ ----

export function decide(view, random, profile = PROFILES.normal) {
    const p = resolve(profile, random);
    const legal = view.legal;
    if (legal.length === 0) return null;
    if (p.random || (p.blunder && random() < p.blunder)) return legal[Math.floor(random() * legal.length)];
    if (p.search && legal.length > 1) return searchMove(view, random, p);
    if (view.phase === 'koi') return { type: 'koi', call: view.hand.length >= 4 };
    const scored = legal.map(move => ({ move, score: simpleScore(view, move) + random() * 0.01 }));
    return scored.reduce((best, entry) => (entry.score > best.score ? entry : best)).move;
}

// この手で取る札（手札かめくった札と、場の札）。取れなければ空
function takenBy(view, move) {
    const card = move.type === 'pick' ? view.pending.card : move.card;
    const matches = view.field.filter(other => monthOf(other) === monthOf(card));
    if (matches.length === 0) return { card, taken: [] };
    return { card, taken: [card, ...(matches.length === 2 ? [move.target] : matches)] };
}

// ふつう：札の種類の値打ちだけ。取れるなら高いものを取り、取れないなら安い札を置く
function simpleScore(view, move) {
    const { card, taken } = takenBy(view, move);
    if (taken.length) return 10 + taken.reduce((sum, id) => sum + KIND_VALUE[kindOf(id)], 0);
    return -KIND_VALUE[kindOf(card)];
}

// つよい：見込みの差がどれだけ良くなるか。場に置く札は、相手に取られたときの損を見積もる
function awareScore(view, move) {
    const me = view.players[view.you].captured;
    const opp = view.players[1 - view.you].captured;
    const now = edge(me, opp, view.sake);
    const { card, taken } = takenBy(view, move);
    if (taken.length) {
        const gain = edge([...me, ...taken], opp, view.sake) - now;
        // 同じ月の札をもう1枚持っているなら、場に残る札もあとで取れる
        return 3 + gain + taken.reduce((sum, id) => sum + KIND_VALUE[kindOf(id)], 0) * 0.15;
    }
    // 見えていない同じ月の札（相手の手札か山にある）
    const seen = new Set([...view.hand, ...view.field, ...me, ...opp]);
    const unseen = DECK.filter(id => monthOf(id) === monthOf(card) && !seen.has(id)).length;
    const mates = view.hand.filter(id => id !== card && monthOf(id) === monthOf(card)).length;
    const risk = unseen === 0 ? 0 : 0.3 + 0.15 * unseen;
    const loss = now - edge(me, [...opp, card], view.sake);
    // 同じ月をもう1枚持っていれば、次に自分で取り返せる
    return -risk * (loss + KIND_VALUE[kindOf(card)] * 0.3) + mates * 0.25 * (1 - risk);
}

// ---- つよい：見えていない札を配り直して、その回の終わりまで試し打ちする ----

// 試し打ちの回数（1手ぶんの合計。打ち切りは時間でなく数で）
const PLAYOUTS = 600;

// 試し打ちで使う、札1枚の値打ち
const WORTH = DECK.map(id => {
    if (HIKARI.includes(id)) return id === RAIN ? 3 : 4.5;
    if (HANAMI.includes(id) || TSUKIMI.includes(id)) return 4.5;
    if (INOSHIKACHO.includes(id) || AKATAN.includes(id) || AOTAN.includes(id)) return 2.8;
    return kindOf(id) === 'kasu' ? 1 : 1.8;
});

function searchMove(view, random, profile) {
    const legal = view.legal;
    const me = view.you;
    const foe = 1 - me;
    const known = new Set([...view.hand, ...view.field, ...view.players.flatMap(p => p.captured)]);
    if (view.pending) known.add(view.pending.card);
    const unseen = DECK.filter(id => !known.has(id));
    const foeCount = view.players[foe].handCount;
    const lead = view.players[me].score - view.players[foe].score;
    // 残りの回が少ないほど、点の差より勝ち負けを重く見る
    const scale = 6 * Math.sqrt(view.rounds - view.round + 0.3);
    const utility = (gain) => Math.tanh((lead + gain) / scale) * scale;
    const totals = legal.map(() => 0);
    const games = Math.max(8, Math.ceil(PLAYOUTS / legal.length));
    for (let k = 0; k < games; k++) {
        const cards = shuffled(unseen, random);
        legal.forEach((move, i) => {
            const state = {
                sake: view.sake,
                hands: me === 0 ? [[...view.hand], cards.slice(0, foeCount)] : [cards.slice(0, foeCount), [...view.hand]],
                stock: cards.slice(foeCount),
                field: [...view.field],
                captured: view.players.map(p => [...p.captured]),
                koi: view.players.map(p => p.koi),
                // こいこいをした人は、今の点を超えると次の役になる
                baseline: view.players.map(p => (p.koi > 0 ? basePoints(p.captured, view) : 0))
            };
            totals[i] += utility(playOutRound(state, view, me, move));
        });
    }
    const prior = (move) => (view.phase === 'koi' ? 0 : awareScore(view, move));
    const scored = legal.map((move, i) => ({ move, score: totals[i] / games + prior(move) + random() * 0.001 }));
    return scored.reduce((best, entry) => (entry.score > best.score ? entry : best)).move;
}

function shuffled(cards, random) {
    const list = [...cards];
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
}

// move を打ったあと、回の終わりまで進める。返す値は me から見た点の差
function playOutRound(state, view, me, move) {
    let seat = me;
    if (move.type === 'koi') {
        if (!move.call) return roundScore(state, me, me);
        state.koi[seat]++;
        state.baseline[seat] = basePoints(state.captured[seat], state);
        seat = 1 - seat;
        if (state.hands[seat].length === 0) return 0;
    } else {
        if (move.type === 'play') {
            const hand = state.hands[seat];
            hand.splice(hand.indexOf(move.card), 1);
            put(state, seat, move.card, move.target);
            put(state, seat, state.stock.pop(), null);
        } else put(state, seat, view.pending.card, move.target);
        const end = settle(state, seat, me);
        if (end !== null) return end;
        seat = 1 - seat;
    }
    for (;;) {
        const hand = state.hands[seat];
        if (hand.length === 0) return 0;
        const card = throwCard(state, hand);
        hand.splice(hand.indexOf(card), 1);
        put(state, seat, card, null);
        put(state, seat, state.stock.pop(), null);
        const end = settle(state, seat, me);
        if (end !== null) return end;
        seat = 1 - seat;
    }
}

// 試し打ちの手：取れる値打ちが大きい札。取れなければ安い札を置く
function throwCard(state, hand) {
    let top = -Infinity;
    let chosen = hand[0];
    for (const card of hand) {
        let best = 0;
        for (const other of state.field) if (monthOf(other) === monthOf(card) && WORTH[other] > best) best = WORTH[other];
        const score = best > 0 ? 10 + best + WORTH[card] : -WORTH[card];
        if (score > top) {
            top = score;
            chosen = card;
        }
    }
    return chosen;
}

// 札を場に合わせる（2枚あるときは、target。なければ値打ちの高いほう）
function put(state, seat, card, target) {
    const matches = state.field.filter(other => monthOf(other) === monthOf(card));
    if (matches.length === 0) {
        state.field.push(card);
        return;
    }
    const took = matches.length === 2 ? [target ?? (WORTH[matches[0]] >= WORTH[matches[1]] ? matches[0] : matches[1])] : matches;
    state.field = state.field.filter(other => !took.includes(other));
    state.captured[seat].push(card, ...took);
}

// 手番の終わりに役が増えていたら、こいこいか勝負かを決める。回が終われば点の差、続くなら null
function settle(state, seat, me) {
    const base = basePoints(state.captured[seat], state);
    if (base <= state.baseline[seat]) return null;
    const other = 1 - seat;
    if (state.hands[seat].length >= 3 && base < DOUBLE_FROM && state.koi[other] === 0 && basePoints(state.captured[other], state) === 0) {
        state.baseline[seat] = base;
        state.koi[seat]++;
        return null;
    }
    return roundScore(state, seat, me);
}

function roundScore(state, winner, me) {
    const { points } = finalPoints(basePoints(state.captured[winner], state), state.koi[1 - winner] > 0);
    return winner === me ? points : -points;
}
