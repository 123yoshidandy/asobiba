/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札や、だれが関係かはのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 出す：出せる札ごとに、「そのトリックの点札の枚数 × (自分の側が取る見込み × 2 − 1) − 札を残す価値」を比べて、一番高い札を出す
 *   - 自分の側が取る見込みは、あとから出す人が上回る確率（出ていない札と、手札の枚数から求める）と、味方である確率で決める
 *   - 味方の取るトリックには点札を足し、取れないトリックには弱い札を捨てる。強い札は、点札が多いトリックに取っておく
 *   - ジョーカーで始めるときは、点札が出やすいマークを選ぶ
 * - easy（やさしい）は、強い札を先に使い、取れないトリックに点札を出すことが多い（残りはほとんどでたらめ。ふつうの決め方は 5%）
 * - normal（ふつう）は、基本の戦略だけで出す（出た札は覚えない。味方は、わかっている関係だけで決める）：
 *   始める：関係は、切り札を3枚以上持てば切り札、なければ切り札以外の A。無関係は、弱い札
 *   続ける：相手が取りそうなら、点札が乗っているときに一番安い札で取る。味方が取りそうなら、点札を足す。ほかは弱い札を捨てる。ときどき誤る
 * - strong（つよい）は、上の見込みの計算で出す。出た札を数え、持たないマークをのぞき、
 *   ほかの人が関係である見込みを推理する（わかった関係・点札を関係に足した人・関係と争った人・切り札のエースの持ち主の絞り込み）。ヒントにも使う
 */

import {
    SUITS, JOKER, PLAYERS, DECK,
    suitOf, rankOf, isFace, facesIn, trickWinner, leadSuitOf, legalCards
} from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.05, poor: 0.7 }, // 5% はふつう、70% はへたな手、残りはでたらめ
    normal: { basic: true, memory: false, blunder: 0.15 },
    strong: { memory: true, blunder: 0, pimc: 20 },
    random: { random: true } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel();

// やさしいは、1手ごとに「ふつう」「へたな手」「でたらめ」のどれかを引く
function resolve(profile, random) {
    if (profile.sensible === undefined) return profile;
    const r = random();
    if (r < profile.sensible) return PROFILES.normal;
    return r < profile.sensible + profile.poor ? { poor: true, blunder: 0 } : PROFILES.random;
}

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

// やさしいのへたな手：強い札を先に使い切る。味方が取りそうなら横取りし、相手が取りそうなら取らずに点札を渡す
function decidePoor(view) {
    const me = view.you;
    const trump = view.trump;
    const legal = view.legal;
    const trick = view.trick;
    const highest = (cards) => cards.reduce((a, b) => (holdCost(b, trump) > holdCost(a, trump) ? b : a));
    if (trick.length === 0) return highest(legal);
    const current = trickWinner(trick, { trump });
    const isAlly = view.youKankei ? current === view.partner : !view.revealed.includes(current);
    if (isAlly) return highest(legal);
    const gifts = legal.filter(c => c !== JOKER && isFace(c) && trickWinner([...trick, { seat: me, card: c }], { trump }) !== me);
    return highest(gifts.length > 0 ? gifts : legal);
}

// ---- 先読み（見えない手札を何通りか仮に配って、最後まで打ってみる）----

const FACES_TOTAL = 16;
const WIN_FACES = 9;

// 仮の手札を配る：自分の手札と出た札をのぞいた札を、ほかの人の枚数ぶんだけ配る
// 持たないとわかっているマークは配らない。関係の相方・わかった関係の条件も守る。守れなければ null
function dealHands(view, voids, random) {
    const me = view.you;
    const trump = view.trump;
    const ace = `A${trump}`;
    const gone = new Set([...view.hand, ...view.played]);
    const pool = DECK.filter(c => !gone.has(c));
    const need = view.players.map((p, x) => (x === me ? 0 : p.count));
    const others = [...Array(PLAYERS).keys()].filter(x => x !== me);
    const canHold = (x, c) => c === JOKER || !voids[x].has(suitOf(c));
    const hands = Array.from({ length: PLAYERS }, () => []);
    // 誰かがすでに出した特別な札の持ち主（その人は関係）
    const playedBy = (card) => [...view.history.flatMap(h => h.plays), ...view.trick].find(p => p.card === card)?.seat;
    const specials = [JOKER, ace].filter(c => pool.includes(c));
    const holders = [];
    for (const c of specials) {
        let seats = others.filter(x => need[x] > 0 && canHold(x, c));
        if (view.youKankei) seats = seats.filter(x => x === view.partner);
        else seats = seats.filter(x => !view.revealed.includes(x) && !holders.includes(x));
        // もう片方の特別な札を出した人は、この札を持たない
        const other = c === JOKER ? ace : JOKER;
        const otherPlayer = playedBy(other);
        if (otherPlayer !== undefined) seats = seats.filter(x => x !== otherPlayer);
        if (seats.length === 0) return null;
        const x = seats[Math.floor(random() * seats.length)];
        hands[x].push(c);
        need[x]--;
        holders.push(x);
        pool.splice(pool.indexOf(c), 1);
    }
    // 残りを、持たないマークをのぞいて配る
    for (let attempt = 0; attempt < 12; attempt++) {
        const rest = [...pool];
        for (let i = rest.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            [rest[i], rest[j]] = [rest[j], rest[i]];
        }
        const out = hands.map(h => [...h]);
        let ok = true;
        // 制約が強い（持たないマークが多い）人から配る
        const order = [...others].sort((a, b) => voids[b].size - voids[a].size);
        for (const x of order) {
            let want = need[x];
            for (let i = 0; i < rest.length && want > 0; i++) {
                if (!canHold(x, rest[i])) continue;
                out[x].push(rest.splice(i, 1)[0]);
                i--;
                want--;
            }
            if (want > 0) { ok = false; break; }
        }
        if (ok) return out;
    }
    return null;
}

// 先読みの中で、全員の手札がわかっているものとして1枚選ぶ（基本の戦略に近い）
function rolloutCard(seat, hand, trick, trump, kankei) {
    const legal = legalCards(hand, trick);
    if (legal.length === 1) return legal[0];
    const ally = (x) => kankei.has(seat) === kankei.has(x);
    const special = (c) => c === JOKER || c === `A${trump}`;
    const isTrump = (c) => c !== JOKER && suitOf(c) === trump;
    const lowest = (cards) => cards.reduce((a, b) => (holdCost(b, trump) < holdCost(a, trump) ? b : a));
    const highest = (cards) => cards.reduce((a, b) => (holdCost(b, trump) > holdCost(a, trump) ? b : a));
    const plain = legal.filter(c => !special(c) && !isTrump(c));
    const weak = legal.filter(c => !special(c) && !isFace(c) && !isTrump(c));
    if (trick.length === 0) {
        if (kankei.has(seat)) {
            const trumps = legal.filter(isTrump);
            if (trumps.length >= 3) return highest(trumps);
            const aces = legal.filter(c => c !== JOKER && rankOf(c) === 14 && !isTrump(c));
            if (aces.length > 0) return aces[0];
        }
        return lowest(weak.length > 0 ? weak : plain.length > 0 ? plain : legal);
    }
    const current = trickWinner(trick, { trump });
    const table = facesIn(trick.map(t => t.card));
    const last = trick.length === PLAYERS - 1;
    if (ally(current)) {
        const feed = plain.filter(isFace);
        if (feed.length > 0 && (last || special(trick.find(t => t.seat === current).card))) return highest(feed);
        return lowest(weak.length > 0 ? weak : legal);
    }
    const wins = legal.filter(c => trickWinner([...trick, { seat, card: c }], { trump }) === seat);
    if (wins.length > 0) {
        const cheapest = lowest(wins);
        const cost = holdCost(cheapest, trump);
        if (cost <= 0.9 ? table > 0 || last : table >= 2 || (last && table >= 1)) return cheapest;
    }
    return lowest(weak.length > 0 ? weak : legal);
}

// ジョーカーで始めるときの、出させるマーク（相手側の点札が多く残るマーク）
function jokerSuit(seat, hands, kankei) {
    let best = SUITS[0];
    let bestScore = -1;
    for (const suit of SUITS) {
        let s = 0;
        hands.forEach((h, x) => {
            if (kankei.has(x) !== kankei.has(seat)) s += h.filter(c => c !== JOKER && suitOf(c) === suit && isFace(c)).length;
        });
        if (s > bestScore) { best = suit; bestScore = s; }
    }
    return best;
}

// 最初に card を出したあと、最後まで打って、自分の側のラウンドの得点（と、点札の差の少しの加点）を返す
function playOut(view, hands, kankei, faces, first, shape) {
    const trump = view.trump;
    const me = view.you;
    const hs = hands.map(h => [...h]);
    const taken = [...faces];
    let trick = view.trick.map(t => ({ ...t }));
    let play = first;
    for (;;) {
        const seat = play.seat;
        hs[seat].splice(hs[seat].indexOf(play.card), 1);
        trick.push(play);
        if (trick.length === PLAYERS) {
            const winner = trickWinner(trick, { trump });
            taken[winner] += facesIn(trick.map(t => t.card));
            trick = [];
            if (hs[winner].length === 0) break;
            const card = rolloutCard(winner, hs[winner], trick, trump, kankei);
            play = card === JOKER ? { seat: winner, card, suit: jokerSuit(winner, hs, kankei) } : { seat: winner, card };
            continue;
        }
        const next = (seat + 1) % PLAYERS;
        const card = rolloutCard(next, hs[next], trick, trump, kankei);
        play = { seat: next, card };
    }
    const side = [...kankei].reduce((s, x) => s + taken[x], 0);
    const win = side >= WIN_FACES;
    const units = (win ? 1 : -1) + (win && side === FACES_TOTAL ? 1 : 0) + (!win && side === 0 ? -3 : 0);
    const mine = kankei.has(me) ? 3 * units : -2 * units;
    return mine + shape * (kankei.has(me) ? side - 8 : 8 - side);
}

function decidePimc(view, random, profile, voids, candidates) {
    const me = view.you;
    const trump = view.trump;
    const ace = `A${trump}`;
    // これまでに取った点札（席ごと）
    const faces = Array(PLAYERS).fill(0);
    view.history.forEach(h => { faces[h.winner] += facesIn(h.plays.map(p => p.card)); });
    const samples = [];
    for (let i = 0; i < profile.pimc * 3 && samples.length < profile.pimc; i++) {
        const dealt = dealHands(view, voids, random);
        if (!dealt) continue;
        dealt[me] = [...view.hand];
        // 関係：ジョーカーと切り札のエースの持ち主（出した人もふくむ）
        const owner = (card) => [...view.history.flatMap(h => h.plays), ...view.trick].find(p => p.card === card)?.seat ?? dealt.findIndex(h => h.includes(card));
        samples.push({ hands: dealt, kankei: new Set([owner(JOKER), owner(ace)]) });
    }
    if (samples.length === 0) return null;
    let best = null;
    for (const cand of candidates) {
        let total = 0;
        for (const s of samples) {
            const first = { seat: me, card: cand.card, ...(cand.suit ? { suit: cand.suit } : {}) };
            // 自分の手番の前に、すでに出ている札は手札から除かれている。自分の手札は view.hand そのまま
            total += playOut(view, s.hands, s.kankei, faces, first, profile.shape ?? 1);
        }
        const value = total / samples.length - holdCost(cand.card, trump) * 0.01;
        if (!best || value > best.value) best = { cand, value };
    }
    return best.cand;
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

    if (profile.poor) return asPlay(decidePoor(view), undefined);
    if (profile.basic) return asPlay(decideBasic(view, random), undefined);

    const me = view.you;
    const trump = view.trump;
    const ctx = { trump };
    const { unseen, voids } = look(view, profile);
    if (profile.pimc) {
        const cands = legal.flatMap(card => (card === JOKER && leading ? SUITS.map(suit => ({ card, suit })) : [{ card }]));
        const picked = decidePimc(view, random, profile, voids, cands);
        if (picked) return asPlay(picked.card, picked.suit);
    }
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
