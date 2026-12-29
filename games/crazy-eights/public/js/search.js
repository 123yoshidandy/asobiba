/**
 * つよいの読み：見えない札（ほかの人の手札と山札）を、見えていることに合う形で何度も配り直し、
 * 候補の手ごとに、局の終わりまで打って比べる。本当の手札や山札の順は使わない。回数で打ち切る
 */

import { SUITS, RANKS, EXCHANGE, ROTATE, pointsOf } from './game.js';

// worlds：配り直す回数。scale：局の途中で、点の差を勝ちの見込みに直す幅。care・pts：読みの中の打ち方の揺れと、点の大きい札を先に出す重み
export const SEARCH = { worlds: 600, scale: 40, care: 1.5, pts: 0.05 };

const WILD_RANK = RANKS.indexOf('8');
const EXCHANGE_RANK = RANKS.indexOf(EXCHANGE);
const ROTATE_RANK = RANKS.indexOf(ROTATE);
const toId = (card) => SUITS.indexOf(card[1]) * 13 + RANKS.indexOf(card[0]);
const POINTS = Array.from({ length: 52 }, (_, c) => pointsOf(RANKS[c % 13] + SUITS[(c / 13) | 0]));
const suitId = (c) => (c / 13) | 0;
const playable = (c, top, suit) => c % 13 === WILD_RANK || suitId(c) === suit || c % 13 === top % 13;

function bestSuitOf(hand, random) {
    const n = [0, 0, 0, 0];
    for (const c of hand) if (c % 13 !== WILD_RANK) n[suitId(c)]++;
    let best = 0;
    let value = -1;
    for (let s = 0; s < 4; s++) {
        const v = n[s] + random() * 0.5;
        if (v > value) { value = v; best = s; }
    }
    return best;
}

// 読みの中の打ち方：8のほかに出せる札があれば、同じスートが多く残る札を出す
function policy(hand, top, suit, random) {
    let best = -1;
    let value = -Infinity;
    let wild = -1;
    const n = [0, 0, 0, 0];
    for (const c of hand) n[suitId(c)]++;
    for (let i = 0; i < hand.length; i++) {
        const c = hand[i];
        if (c % 13 === WILD_RANK) { wild = i; continue; }
        if (suitId(c) !== suit && c % 13 !== top % 13) continue;
        const v = n[suitId(c)] - 1 + POINTS[c] * SEARCH.pts + random() * SEARCH.care;
        if (v > value) { value = v; best = i; }
    }
    return best >= 0 ? best : wild;
}

const take = (hand, i) => {
    const card = hand[i];
    hand[i] = hand[hand.length - 1];
    hand.pop();
    return card;
};

// 手札がいちばん少ない相手
const fewest = (s) => {
    let best = -1;
    for (let p = 0; p < s.hands.length; p++) if (p !== s.turn && (best < 0 || s.hands[p].length < s.hands[best].length)) best = p;
    return best;
};

// 同じ数字の札を重ねる。一番上は、残る手札に多いスートの札。戻り値は、場の一番上になる札
function stackRest(hand, card) {
    const group = [];
    for (let i = hand.length - 1; i >= 0; i--) if (hand[i] % 13 === card % 13) group.push(take(hand, i));
    if (!group.length) return card;
    const n = [0, 0, 0, 0];
    for (const c of hand) n[suitId(c)]++;
    return group.reduce((best, c) => (n[suitId(c)] > n[suitId(best)] ? c : best));
}

// move（人が選ぶ出し方）があれば、そのとおりに出す。なければ、読みの中の打ち方で重ねる
function play(s, index, declared, random, move = null) {
    const hand = s.hands[s.turn];
    let card = take(hand, index);
    s.buried.push(s.top);
    if (move?.more) {
        for (const id of move.more) { s.buried.push(card); card = take(hand, hand.indexOf(id)); }
    } else if (!move && s.stack && card % 13 !== WILD_RANK) {
        const top = stackRest(hand, card);
        if (top !== card) s.buried.push(card);
        card = top;
    }
    s.top = card;
    s.suit = card % 13 === WILD_RANK ? (declared ?? bestSuitOf(hand, random)) : suitId(card);
    s.drew = false;
    if (hand.length === 0) { s.winner = s.turn; return; }
    if (s.swap && card % 13 === EXCHANGE_RANK) {
        const target = move?.target ?? fewest(s);
        s.hands[s.turn] = s.hands[target];
        s.hands[target] = hand;
    } else if (s.swap && card % 13 === ROTATE_RANK) {
        const count = s.hands.length;
        s.hands = s.hands.map((_, p) => s.hands[(p + count - 1) % count]);
    }
    s.turn = (s.turn + 1) % s.hands.length;
}

function pass(s) {
    s.drew = false;
    s.turn = (s.turn + 1) % s.hands.length;
}

// 山札から1枚引く（山札がなければ場の下の札を混ぜる）。引けなければ false
function draw(s, random) {
    if (s.pile.length === 0) {
        if (s.buried.length === 0) return false;
        s.pile = s.buried;
        s.buried = [];
        for (let i = s.pile.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            [s.pile[i], s.pile[j]] = [s.pile[j], s.pile[i]];
        }
    }
    s.hands[s.turn].push(s.pile.pop());
    s.drew = true;
    return true;
}

function rollout(s, random) {
    let skips = 0;
    for (let step = 0; step < 400 && s.winner === null; step++) {
        const hand = s.hands[s.turn];
        const i = policy(hand, s.top, s.suit, random);
        if (i >= 0) { skips = 0; play(s, i, null, random); continue; }
        if (s.drew) { pass(s); continue; }
        if (draw(s, random)) {
            skips = 0;
            if (!playable(hand[hand.length - 1], s.top, s.suit)) pass(s);
            continue;
        }
        pass(s);
        if (++skips >= s.hands.length) break;
    }
}

// 局の終わりの値打ち
function valueOf(s, view) {
    const me = view.you;
    const points = s.hands.map(hand => hand.reduce((sum, c) => sum + POINTS[c], 0));
    if (view.rounds === 1) {
        if (s.winner !== null) return s.winner === me ? 1 : 0;
        return points[me] <= Math.min(...points) ? 1 : 0;
    }
    const totals = points.map((p, i) => p + view.totals[i]);
    const rival = Math.min(...totals.filter((_, i) => i !== me));
    const margin = rival - totals[me];
    const left = view.rounds - 1 - view.round;
    if (left <= 0) return (margin >= 0 ? 1 : 0) + margin * 0.0002;
    return 1 / (1 + Math.exp(-margin / (SEARCH.scale * Math.sqrt(left))));
}

// moves：{ type, card?, suit? } の並び。見えない札を配り直して最後まで打ち、値打ちの平均を返す
export function evaluate(view, moves, random) {
    const known = new Set([...view.hand, ...view.discards]);
    const unseen = [];
    for (let c = 0; c < 52; c++) if (!known.has(RANKS[c % 13] + SUITS[(c / 13) | 0])) unseen.push(c);
    const mine = view.hand.map(toId);
    const top = toId(view.discards[view.discards.length - 1]);
    const buried = view.discards.slice(0, -1).map(toId);
    const total = moves.map(() => 0);
    const order = view.players.map((_, seat) => seat).filter(seat => seat !== view.you)
        .sort((a, b) => view.lacks[b].length - view.lacks[a].length);
    for (let w = 0; w < SEARCH.worlds; w++) {
        const pool = [...unseen];
        for (let i = pool.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        const hands = view.players.map(() => []);
        hands[view.you] = mine;
        for (const seat of order) {
            const lacks = view.lacks[seat].map(x => SUITS.indexOf(x));
            const hand = hands[seat];
            const count = view.players[seat].count;
            for (let i = pool.length - 1; i >= 0 && hand.length < count; i--) {
                if (!lacks.includes(suitId(pool[i]))) hand.push(pool.splice(i, 1)[0]);
            }
            while (hand.length < count && pool.length) hand.push(pool.pop());
        }
        const seedState = Math.floor(random() * 4294967296) >>> 0;
        moves.forEach((move, m) => {
            const s = { hands: hands.map(h => [...h]), pile: [...pool], buried: [...buried], top, suit: SUITS.indexOf(view.suit), turn: view.you, drew: view.drew, winner: null, stack: view.stack, swap: view.swap };
            let x = seedState || 1;
            const rng = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
            if (move.type === 'play') play(s, s.hands[view.you].indexOf(toId(move.card)), move.suit === null ? null : SUITS.indexOf(move.suit), rng, { more: move.more?.map(toId), target: move.target });
            else if (move.type === 'pass') pass(s);
            else if (draw(s, rng)) { if (!playable(s.hands[s.turn].at(-1), s.top, s.suit)) pass(s); } else pass(s);
            rollout(s, rng);
            total[m] += valueOf(s, view);
        });
    }
    return total.map(v => v / SEARCH.worlds);
}
