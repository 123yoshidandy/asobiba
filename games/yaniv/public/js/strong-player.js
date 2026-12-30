/**
 * 「つよい」CPU の判断（ヒントは cpu-player.js の決め方のまま）
 * 見えていない札（山札と相手の手札）を何度も仮に配り直し、手ごとにラウンドの終わりまで試し打ちして、勝つ見込みが高い手を選ぶ
 * 本当の手札・山札の並びは使わない（ビューと、そこから分かる札だけ）。試し打ちの回数は決まっていて、乱数はシードから作る
 */

import { DECK, YANIV_MAX, ASSAF_PENALTY, HALVE_STEP, groupShape, groupEnds, discardOptions } from './game.js';

// 調整値（CPU 同士の対戦で決める）
export const P = {
    budget: [0, 0, 2000, 2000, 1600, 1200], // 1回の判断で使う試し打ちの数（人数ごと。候補で分ける）
    keep: 6,         // 試し打ちで比べる捨て方と引き方の組の数
    bias: 0.04,      // 相手は高い札を残しにくい、と見込む強さ
    synergy: 0.8,    // まとめて捨てられる形を残す得
    ready: 2,        // ヤニブできる手札になる得
    mean: 5.5,       // 山札の1枚の点の見込み（試し打ちの中）
    call: 7,         // 試し打ちで、この点以下ならヤニブする
    temper: 30,      // 点の差を勝つ見込みに直すときの幅
    point: 0.006,    // 手の見た目の良さ（手札の点）を足す重み
    maxTurns: 40,
    stale: 25        // このラウンドに自分がこの枚数以上を捨てたら、山札からだけ引く（同じ捨て札の取り合いが終わらなくなるのを防ぐ）
};

// 札は 0〜53 の番号（マーク×13＋数字−1。52・53 はジョーカー）
const index = new Map(DECK.map((card, i) => [card, i]));
const RANK = DECK.map((_, i) => (i < 52 ? (i % 13) + 1 : 0));
const SUIT = DECK.map((_, i) => (i < 52 ? Math.floor(i / 13) : -1));
const POINT = RANK.map(r => Math.min(10, r));

const sum = (hand) => hand.reduce((s, c) => s + POINT[c], 0);

// 手札の部分（ビットの並び）ごとに、点・札の内訳と、捨てられる点（形でなければ -1）を作る
// group・single は、その部分の中で一番の「まとめて捨てる点」と「1枚の点」
const newTable = () => ({
    table: new Int8Array(64), group: new Int8Array(64), single: new Int8Array(64), points: new Int8Array(64),
    count: new Int8Array(64), jokers: new Int8Array(64), ranks: new Int16Array(64), suits: new Int8Array(64), pair: new Int8Array(64)
});
const scratch = newTable();

// from より小さい番号の部分は、前に入れたものをそのまま使う（札を1枚足したときは、足した札を含む部分だけを調べる）
function fill(t, hand, from = 1) {
    const size = 1 << hand.length;
    for (let mask = from; mask < size; mask++) {
        const top = 31 - Math.clz32(mask);
        const prev = mask ^ (1 << top);
        const c = hand[top];
        const joker = c >= 52;
        const bit = joker ? 0 : 1 << RANK[c];
        const count = t.count[prev] + 1;
        const jokers = t.jokers[prev] + (joker ? 1 : 0);
        const ranks = t.ranks[prev] | bit;
        const suits = t.suits[prev] | (joker ? 0 : 1 << SUIT[c]);
        const pair = t.pair[prev] || (t.ranks[prev] & bit) ? 1 : 0; // 同じ数字があるか
        t.count[mask] = count;
        t.jokers[mask] = jokers;
        t.ranks[mask] = ranks;
        t.suits[mask] = suits;
        t.pair[mask] = pair;
        const points = t.points[prev] + POINT[c];
        t.points[mask] = points;
        let v = -1;
        if (count === 1 || !(ranks & (ranks - 1))) v = points; // 1枚か、同じ数字
        else if (count >= 3 && !pair && !(suits & (suits - 1))) {
            const gap = 32 - Math.clz32(ranks) - (31 - Math.clz32(ranks & -ranks)) - (count - jokers);
            if (gap <= jokers) v = points;
        }
        t.table[mask] = v;
        const one = count === 1;
        let group = one ? 0 : Math.max(0, v);
        let single = one ? v : 0;
        for (let bits = one ? 0 : mask; bits; bits &= bits - 1) {
            const sub = mask ^ (bits & -bits);
            if (t.group[sub] > group) group = t.group[sub];
            if (t.single[sub] > single) single = t.single[sub];
        }
        t.group[mask] = group;
        t.single[mask] = single;
    }
}

// 残り（rest の部分）で、まとめて捨てると得な点
const bonus = (t, rest) => (t.group[rest] > t.single[rest] ? t.group[rest] - t.single[rest] : 0);

// 捨てる部分を、並べたときの左端と右端
function endsOf(cards) {
    if (cards.length === 1) return cards;
    const real = cards.filter(c => c < 52);
    const jokers = cards.filter(c => c >= 52);
    if (!real.length) return [jokers[0], jokers.at(-1)];
    real.sort((a, b) => a - b);
    if (real.every(c => RANK[c] === RANK[real[0]])) return [real[0], jokers.length ? jokers.at(-1) : real.at(-1)];
    let low = RANK[real[0]];
    let high = RANK[real.at(-1)];
    let spare = cards.length - (high - low + 1);
    while (spare > 0 && high < 13) { high++; spare--; }
    low -= spare;
    const left = low === RANK[real[0]] ? real[0] : jokers[0];
    const right = high === RANK[real.at(-1)] ? real.at(-1) : jokers.at(-1);
    return [left, right];
}

// 試し打ちの中の1手。手札を書き換え、捨てた組と引いた札を state に反映する
function playTurn(state, seat) {
    const hand = state.hands[seat];
    const n = hand.length;
    fill(scratch, hand);
    const { table } = scratch;
    const full = (1 << n) - 1;
    const total = sum(hand);
    let best = Infinity, mask = 0, take = -1;
    for (let m = 1; m <= full; m++) {
        if (table[m] < 0) continue;
        const left = total - scratch.points[m];
        const cost = left + P.mean - P.synergy * bonus(scratch, full ^ m) - (left <= 2 ? P.ready : 0);
        if (cost < best) { best = cost; mask = m; take = -1; }
    }
    // 端の札を足した手札での良さ
    const ends = endsOf(state.top);
    for (let e = 0; e < ends.length; e++) {
        const end = ends[e];
        if (e && end === ends[0]) continue;
        hand.push(end);
        fill(scratch, hand, 1 << n);
        const nextFull = (1 << (n + 1)) - 1;
        for (let m = 1; m <= full; m++) {
            if (table[m] < 0) continue;
            const points = total + POINT[end] - scratch.points[m];
            const cost = points - P.synergy * bonus(scratch, nextFull ^ m) - (points <= YANIV_MAX ? P.ready : 0);
            if (cost < best) { best = cost; mask = m; take = end; }
        }
        hand.pop();
    }
    const thrown = [];
    const kept = [];
    for (let i = 0; i < n; i++) ((mask >> i) & 1 ? thrown : kept).push(hand[i]);
    move(state, seat, kept, thrown, take);
}

// 捨てたあとに、引く（take が -1 なら山札）
function draw(state, seat, take) {
    const hand = state.hands[seat];
    if (take >= 0) {
        state.top.splice(state.top.indexOf(take), 1);
        hand.push(take);
    } else {
        if (!state.stock.length) {
            state.stock = state.pile;
            state.pile = [];
            shuffle(state.stock, state.random);
        }
        if (state.stock.length) hand.push(state.stock.pop());
    }
}

// 捨てて引く。引けるのは、直前の組（state.top）の端
function move(state, seat, kept, thrown, take) {
    state.hands[seat] = kept;
    draw(state, seat, take);
    state.pile.push(...state.top);
    state.top = thrown;
}

function shuffle(cards, random) {
    for (let i = cards.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [cards[i], cards[j]] = [cards[j], cards[i]];
    }
}

// ラウンドが終わったあとの、me の勝つ見込み（caller が null なら、宣言なしで打ち切り）
function outcome(view, hands, caller, me) {
    const totals = hands.map(sum);
    let low = Infinity, assafer = -1;
    const count = totals.length;
    if (caller !== null) {
        for (let k = 1; k < count; k++) {
            const s = (caller + k) % count;
            if (totals[s] < low) { low = totals[s]; assafer = s; }
        }
        if (low > totals[caller]) assafer = -1;
    } else assafer = totals.indexOf(Math.min(...totals));
    const scores = totals.map((total, seat) => {
        let gain = seat === assafer ? 0 : total;
        if (seat === caller) gain = assafer < 0 ? 0 : total + ASSAF_PENALTY;
        const score = view.players[seat].score + gain;
        return score > 0 && score % HALVE_STEP === 0 ? score / 2 : score;
    });
    const best = Math.min(...scores);
    if (Math.max(...scores) > view.target) return scores[me] === best ? 1 / scores.filter(s => s === best).length : 0;
    let whole = 0;
    for (const score of scores) whole += Math.exp((best - score) / P.temper);
    return Math.exp((best - scores[me]) / P.temper) / whole;
}

// 見えていない札を配り直した局面
function deal(view, unseen, random) {
    const deck = unseen.slice();
    shuffle(deck, random);
    const hands = view.players.map(p => {
        if (p.id === view.you) return view.hand.map(c => index.get(c));
        const hand = p.known.map(c => index.get(c));
        const bias = P.bias * Math.min(1, p.thrown.length / 3);
        const skipped = [];
        while (hand.length < p.count && deck.length) {
            const card = deck.pop();
            if (random() < bias * POINT[card]) skipped.push(card);
            else hand.push(card);
        }
        while (hand.length < p.count && skipped.length) hand.push(skipped.pop());
        deck.push(...skipped);
        return hand;
    });
    shuffle(deck, random);
    return { hands, stock: deck };
}

// seat の番から、だれかがヤニブするまで打つ
function finish(view, state, seat, me) {
    const count = state.hands.length;
    for (let turn = 0; turn < P.maxTurns; turn++) {
        if (sum(state.hands[seat]) <= P.call) return outcome(view, state.hands, seat, me);
        playTurn(state, seat);
        seat = (seat + 1) % count;
    }
    return outcome(view, state.hands, null, me);
}

// 今の操作（ヤニブ・捨てる・引く）を選ぶ
export function chooseStrongCommand(view, random) {
    const me = view.you;
    const count = view.players.length;
    const next = (me + 1) % count;
    const seen = new Set([...view.hand, ...view.pileCards, ...view.players.flatMap(p => (p.id === me ? [] : p.known))]);
    const unseen = DECK.map((_, i) => i).filter(i => !seen.has(DECK[i]));
    const mine = view.hand.map(c => index.get(c));
    const top = view.top.map(c => index.get(c));
    const under = view.pileCards.map(c => index.get(c)).filter(c => !top.includes(c));
    const candidates = [];
    const stale = view.players[me].thrown.length >= P.stale && view.stockCount > 0;
    const pickEnds = stale ? [] : groupEnds(view.pickable);

    if (view.phase === 'draw') {
        // top は自分が捨てた組。引けるのは、その前の組（pickable）の端
        const pickable = view.pickable.map(c => index.get(c));
        const sources = [...(view.stockCount > 0 ? [null] : []), ...pickEnds];
        const rest = under.filter(c => !pickable.includes(c));
        for (const card of sources) {
            const take = card === null ? -1 : index.get(card);
            candidates.push({
                command: card === null ? { type: 'draw', from: 'stock' } : { type: 'draw', from: 'discard', card },
                value: 0,
                run: (state) => {
                    state.pile = [...rest, ...pickable.filter(c => c !== take)];
                    state.top = top.slice();
                    if (take >= 0) state.hands[me].push(take);
                    else draw(state, me, -1);
                    return finish(view, state, next, me);
                }
            });
        }
    } else {
        const total = sum(mine);
        if (total <= YANIV_MAX) {
            candidates.push({ command: { type: 'yaniv' }, value: 0, call: true, run: (state) => outcome(view, state.hands, me, me) });
        }
        const options = [];
        const sources = [...(view.stockCount > 0 ? [-1] : []), ...pickEnds.map(c => index.get(c))];
        for (const shape of discardOptions(view.hand)) {
            const thrown = shape.cards.map(c => index.get(c));
            const kept = mine.filter(c => !thrown.includes(c));
            for (const take of sources) {
                const hand = take < 0 ? kept : [...kept, take];
                const points = sum(hand) + (take < 0 ? P.mean : 0);
                fill(scratch, hand);
                const cost = points - P.synergy * bonus(scratch, (1 << hand.length) - 1) - (points <= YANIV_MAX ? P.ready : 0);
                options.push({ cost, thrown, kept, take, shape });
            }
        }
        options.sort((a, b) => a.cost - b.cost || b.shape.points - a.shape.points);
        for (const option of options.slice(0, P.keep)) {
            candidates.push({
                command: { type: 'discard', cards: option.shape.cards },
                value: -P.point * option.cost,
                run: (state) => {
                    state.pile = under.slice();
                    state.top = top.slice();
                    move(state, me, option.kept.slice(), option.thrown.slice(), option.take);
                    return finish(view, state, next, me);
                }
            });
        }
    }
    if (candidates.length < 2) return candidates[0]?.command ?? null;

    // 全部の候補を同じ配り方で打ち比べ、回ごとに下の半分を外して、残りに回数を回す
    let alive = candidates.map((candidate) => ({ candidate, wins: 0, games: 0 }));
    const rounds = Math.ceil(Math.log2(candidates.length));
    const score = (entry) => entry.wins / entry.games + entry.candidate.value;
    for (let round = 0; round < rounds; round++) {
        const samples = Math.ceil(P.budget[count] / rounds / alive.length);
        for (let s = 0; s < samples; s++) {
            const world = deal(view, unseen, random);
            const seed = Math.floor(random() * 2 ** 31) + 1;
            for (const entry of alive) {
                let x = seed;
                const state = { hands: world.hands.map(h => h.slice()), stock: world.stock.slice(), pile: [], top: [], random: () => (x = (x * 48271) % 2147483647) / 2147483647 };
                entry.wins += entry.candidate.run(state);
                entry.games++;
            }
        }
        alive.sort((a, b) => score(b) - score(a));
        alive = alive.slice(0, Math.ceil(alive.length / 2));
    }
    return alive[0].candidate.command;
}
