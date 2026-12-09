/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札や、だれが関係かはのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 出す：出せる札ごとに、「そのトリックの点札の枚数 × (自分の側が取る見込み × 2 − 1) − 札を残す価値」を比べて、一番高い札を出す
 *   - 自分の側が取る見込みは、あとから出す人が上回る確率（出ていない札と、手札の枚数から求める）と、味方である確率で決める
 *   - 味方の取るトリックには点札を足し、取れないトリックには弱い札を捨てる。強い札は、点札が多いトリックに取っておく
 *   - ジョーカーで始めるときは、点札が出やすいマークを選ぶ
 * - easy（やさしい）は、ほとんどでたらめに選び、15% だけふつうの決め方で選ぶ
 * - normal（ふつう）は、基本の戦略だけで出す（出た札は覚えない。味方は、わかっている関係だけで決める）：
 *   始める：関係は、切り札を3枚以上持てば切り札、なければ切り札以外の A。無関係は、弱い札
 *   続ける：相手が取りそうなら、点札が乗っているときに一番安い札で取る。味方が取りそうなら、点札を足す。ほかは弱い札を捨てる。ときどき誤る
 * - strong（つよい）は、上の見込みの計算で出す。出た札を数え、持たないマークをのぞき、
 *   ほかの人が関係である見込みを推理する（わかった関係・点札を関係に足した人・関係と争った人・切り札のエースの持ち主の絞り込み）。ヒントにも使う
 */

import {
    SUITS, JOKER, PLAYERS, DECK,
    suitOf, rankOf, isFace, facesIn, trickWinner, leadSuitOf
} from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { basic: true, memory: false, blunder: 0.15 },
    strong: { memory: true, blunder: 0 },
    random: { random: true } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export function normalizeLevel(id) {
    if (id === 'easy' || id === 'practice' || id === 'novice' || id === '見習い') return 'easy';
    if (id === 'strong' || id === 'hard' || id === 'expert' || id === 'master') return 'strong';
    return 'normal';
}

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
    return decidePlay(view, cpuRandom(game, seat), profile);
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
    const card = game.legalFor(seat)[0];
    return game.applyCommand(seat, card === JOKER && game.trick.length === 0 ? { type: 'play', card, suit: 'S' } : { type: 'play', card });
}

// ---- 札の価値 ----

// k枚を持つ人が、n枚の中の h 枚のうち、少なくとも1枚を持つ確率
function atLeastOne(n, k, h) {
    if (h <= 0 || n <= 0 || k <= 0) return 0;
    if (k >= n) return 1;
    let none = 1;
    for (let i = 0; i < h; i++) none *= Math.max(0, n - k - i) / (n - i);
    return 1 - none;
}

// 強い札は、安く使わずに残す（cpu-match で、1〜4 を比べて決めた。大きいほど、強い札を大事にする）
const HOLD_WEIGHT = 3;

// 札を残す価値（あとで取れる点札の見込み）
export function holdCost(card, trump) {
    if (card === JOKER) return 2.0;
    const rank = rankOf(card);
    if (suitOf(card) === trump) return rank === 14 ? 1.5 : rank === 13 ? 0.9 : rank === 12 ? 0.7 : 0.35 + rank / 40;
    return rank === 14 ? 0.8 : rank === 13 ? 0.4 : rank / 60;
}

// 見えている札と、持たないマーク
function look(view, profile) {
    const seen = new Set([...view.hand, ...view.trick.map(t => t.card)]);
    const voids = Array.from({ length: PLAYERS }, () => new Set());
    if (profile.memory) {
        view.played.forEach(c => seen.add(c));
        const note = (plays, leadSuit) => plays.slice(1).forEach(p => {
            if (p.card !== JOKER && suitOf(p.card) !== leadSuit) voids[p.seat].add(leadSuit);
        });
        view.history.forEach(h => note(h.plays, h.leadSuit));
        if (view.trick.length > 0) note(view.trick, leadSuitOf(view.trick));
    }
    return { unseen: DECK.filter(c => !seen.has(c)), voids };
}

// 各席が関係である見込み（自分が関係なら、相方が 1、ほかは 0。自分が無関係なら、わかった関係が 1、残りは推理）
export function kankeiOdds(view, voids, profile) {
    const me = view.you;
    const odds = Array(PLAYERS).fill(0);
    if (view.youKankei) {
        if (view.partner !== null) odds[view.partner] = 1;
        return odds;
    }
    const known = view.revealed.filter(s => s !== me);
    known.forEach(s => { odds[s] = 1; });
    const slots = 2 - known.length;
    const cand = [...Array(PLAYERS).keys()].filter(x => x !== me && !known.includes(x));
    if (slots <= 0 || cand.length === 0) return odds;
    const weight = Object.fromEntries(cand.map(x => [x, 1]));
    if (profile.memory) {
        const trumpAce = `A${view.trump}`;
        const aceOut = view.played.includes(trumpAce) || view.hand.includes(trumpAce);
        const jokerOut = view.played.includes(JOKER);
        // 切り札のエースの持ち主は、切り札を持たない人ではない（エースがまだ出ていなくて、ジョーカーが出たあとは、確実）
        cand.forEach(x => {
            if (!voids[x].has(view.trump) || aceOut) return;
            weight[x] *= jokerOut ? 0 : 0.6;
        });
        const trick = (h) => {
            const win = h.winner;
            h.plays.forEach(p => {
                if (!(p.seat in weight) || weight[p.seat] === 0) return;
                // わかった関係が取るトリックに点札を足した人は、相方らしい。わかった関係と争って取った人は、相方らしくない
                if (known.includes(win) && p.seat !== win && isFace(p.card)) weight[p.seat] *= 1.7;
                else if (win === p.seat && known.some(k => h.plays.findIndex(q => q.seat === k) >= 0 && h.plays.findIndex(q => q.seat === k) < h.plays.findIndex(q => q.seat === p.seat))) weight[p.seat] *= 0.5;
            });
        };
        view.history.forEach(trick);
    }
    const total = cand.reduce((s, x) => s + weight[x], 0);
    cand.forEach(x => { odds[x] = total > 0 ? Math.min(1, slots * weight[x] / total) : slots / cand.length; });
    return odds;
}

// 各席が味方である確率（自分は 1）
function allyOdds(view, voids, profile) {
    const me = view.you;
    const kankei = kankeiOdds(view, voids, profile);
    const ally = Array(PLAYERS).fill(0);
    for (let x = 0; x < PLAYERS; x++) ally[x] = view.youKankei ? kankei[x] : 1 - kankei[x];
    ally[me] = 1;
    return ally;
}

// ふつう：基本の戦略で、出す札を決める
function decideBasic(view, random) {
    const me = view.you;
    const trump = view.trump;
    const ctx = { trump };
    const legal = view.legal;
    const trick = view.trick;
    const kankeiMe = view.youKankei;
    // 味方：関係は相方、無関係は、わかった関係でない人
    const isAlly = (x) => (x === me ? true : kankeiMe ? x === view.partner : !view.revealed.includes(x));
    const special = (c) => c === JOKER || c === `A${trump}`;
    const lowest = (cards) => cards.reduce((a, b) => (holdCost(b, trump) < holdCost(a, trump) ? b : a));
    const highest = (cards) => cards.reduce((a, b) => (holdCost(b, trump) > holdCost(a, trump) ? b : a));
    const isTrump = (c) => c !== JOKER && suitOf(c) === trump;
    const plain = legal.filter(c => !special(c) && !isTrump(c));
    const weak = legal.filter(c => !special(c) && !isFace(c) && !isTrump(c));

    if (trick.length === 0) {
        if (kankeiMe) {
            const trumps = legal.filter(c => isTrump(c));
            if (trumps.length >= 3) return highest(trumps);
            const aces = legal.filter(c => c !== JOKER && rankOf(c) === 14 && !isTrump(c));
            if (aces.length > 0) return aces[Math.floor(random() * aces.length)];
        }
        const pool = weak.length > 0 ? weak : plain.length > 0 ? plain : legal;
        return lowest(pool);
    }

    const current = trickWinner(trick, ctx);
    const table = facesIn(trick.map(t => t.card));
    const last = trick.length === PLAYERS - 1;
    if (current !== me && isAlly(current)) {
        // 味方が取るトリックには、点札を足す
        const feed = plain.filter(isFace);
        if (feed.length > 0 && (last || special(trick.find(t => t.seat === current).card))) return highest(feed);
        return lowest(weak.length > 0 ? weak : legal);
    }
    const wins = legal.filter(c => trickWinner([...trick, { seat: me, card: c }], ctx) === me);
    if (wins.length > 0) {
        const cheapest = lowest(wins);
        const cost = holdCost(cheapest, trump);
        if (cost <= 0.9 ? table > 0 || last : table >= 2 || (last && table >= 1)) return cheapest;
    }
    return lowest(weak.length > 0 ? weak : legal);
}

// 出す札（と、ジョーカーで始めるときのマーク）を決める
export function decidePlay(view, random, profile = PROFILES.normal) {
    const legal = view.legal;
    if (legal.length === 0) return null;
    const leading = view.trick.length === 0;
    const asPlay = (card, suit) => (card === JOKER && leading ? { type: 'play', card, suit: suit ?? SUITS[Math.floor(random() * SUITS.length)] } : { type: 'play', card });
    if (legal.length === 1 && !(leading && legal[0] === JOKER)) return asPlay(legal[0]);
    profile = resolve(profile, random);
    if (profile.random || random() < profile.blunder) return asPlay(legal[Math.floor(random() * legal.length)]);

    if (profile.basic) return asPlay(decideBasic(view, random), undefined);

    const me = view.you;
    const trump = view.trump;
    const ctx = { trump };
    const { unseen, voids } = look(view, profile);
    const ally = allyOdds(view, voids, profile);
    const trumpsLeft = unseen.filter(c => c !== JOKER && suitOf(c) === trump).length;
    const myTrumps = view.hand.filter(c => c !== JOKER && suitOf(c) === trump).length;
    const factor = Math.max(0, view.hand.length - 1) / 9;

    const candidates = legal.flatMap(card => (card === JOKER && leading ? SUITS.map(suit => ({ card, suit })) : [{ card }]));
    let best = null;
    for (const cand of candidates) {
        const play = { seat: me, card: cand.card, ...(cand.suit ? { suit: cand.suit } : {}) };
        const after = [...view.trick, play];
        const leadSuit = leadSuitOf(after);
        const winner = trickWinner(after, ctx);
        const remaining = Array.from({ length: PLAYERS - after.length }, (_, i) => (me + 1 + i) % PLAYERS);
        let enemyNone = 1;
        let allyNone = 1;
        for (const x of remaining) {
            const pool = unseen.filter(u => u === JOKER || !voids[x].has(suitOf(u)));
            const n = pool.length;
            const k = view.players[x].count;
            let free = 0;
            let cond = 0;
            for (const u of pool) {
                if (trickWinner([...after, { seat: x, card: u }], ctx) !== x) continue;
                if (u === JOKER || suitOf(u) === leadSuit) free++;
                else cond++;
            }
            const sameSuit = pool.filter(u => u !== JOKER && suitOf(u) === leadSuit).length;
            const pVoid = voids[x].has(leadSuit) ? 1 : 1 - atLeastOne(n, k, sameSuit);
            const beat = 1 - (1 - atLeastOne(n, k, free)) * (1 - pVoid * atLeastOne(n, k, cond));
            enemyNone *= 1 - (1 - ally[x]) * beat;
            allyNone *= 1 - ally[x] * beat;
        }
        const keep = ally[winner] * enemyNone + (1 - ally[winner]) * (1 - allyNone);
        let faces = facesIn(after.map(t => t.card));
        // ジョーカーで始めるときは、点札が出やすいマークで、ほかの人に出させる
        if (cand.card === JOKER && cand.suit) {
            const inSuit = unseen.filter(u => u !== JOKER && suitOf(u) === cand.suit);
            if (inSuit.length > 0) faces += 4 * 0.8 * (inSuit.filter(isFace).length / inSuit.length);
        }
        let value = faces * (2 * keep - 1) - holdCost(cand.card, trump) * factor * HOLD_WEIGHT - rankOf(cand.card) * 0.002;
        // 関係は、切り札で始めて、相手の切り札を出させる
        if (leading && view.youKankei && suitOf(cand.card) === trump && myTrumps >= 3) value += 0.6 * (trumpsLeft / (trumpsLeft + 2));
        if (!best || value > best.value) best = { cand, value };
    }
    return asPlay(best.cand.card, best.cand.suit);
}

// ヒント：人が操作する番に、CPU（揺れのない設定）が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}
