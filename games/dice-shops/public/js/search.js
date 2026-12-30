// つよい CPU の読み：目ごとに、この回の残りを何回も試し、受け取り（最後の回は勝ち負け）がいちばんよくなる目を選ぶ
// これから振る目は、ゲームの乱数ではなく、読みのための乱数で作る。札の山は見ない

import { SHOPS, ROUNDS } from './game.js';

// 盤の形：counts[店 * 幅 + 持ち主]（持ち主の最後は白）
function fromGame(game, seat) {
    const n = game.players.length;
    const width = n + 1;
    const counts = new Int32Array(SHOPS * width);
    game.shops.forEach((shop, s) => shop.counts.forEach((c, who) => { counts[s * width + who] = c; }));
    return {
        n, width, seat, counts,
        notes: game.shops.map(shop => shop.notes),
        own: game.players.map(p => p.dice),
        white: game.players.map(p => p.white),
        money: game.players.map(p => p.money),
        cards: game.players.map(p => p.notes),
        last: game.round >= ROUNDS
    };
}

// 店の who の受け取り（同じ数の持ち主は全員外れ、残りが多い順に大きい札から）
function awardOf(counts, base, width, notes, who) {
    const mine = counts[base + who];
    if (!mine) return 0;
    let above = 0;
    for (let i = 0; i < width; i++) {
        if (i === who) continue;
        const other = counts[base + i];
        if (other === mine) return 0;
        if (other < mine) continue;
        // 自分より多い数は、その数の持ち主が1人だけのときに札を取る
        let shared = false;
        for (let j = 0; j < width; j++) if (j !== i && counts[base + j] === other) { shared = true; break; }
        if (!shared) above++;
    }
    return above < notes.length ? notes[above] : 0;
}

// 店1つの、seat にとっての値（自分の受け取りから、ほかの人の受け取りを少し引く。白の分は引かない）
function shopValue(state, s, seat, rival) {
    const { counts, width, n } = state;
    const base = s * width;
    let value = 0;
    for (let who = 0; who < n; who++) {
        if (!counts[base + who]) continue;
        const got = awardOf(counts, base, width, state.notes[s], who);
        value += who === seat ? got : -got * rival / (n - 1);
    }
    return value;
}

// 試し打ちの中の手：今の形のまま終わったら得な目（使うサイコロは少ないほうがよい）
function choose(state, turn, own, white, style) {
    const { counts, width, n } = state;
    let best = -1;
    let bestValue = -Infinity;
    for (let face = 0; face < SHOPS; face++) {
        const a = own[face];
        const b = white[face];
        if (!a && !b) continue;
        const base = face * width;
        const before = shopValue(state, face, turn, style.rival);
        counts[base + turn] += a;
        counts[base + n] += b;
        const value = shopValue(state, face, turn, style.rival) - before - (a + b) * style.keep;
        counts[base + turn] -= a;
        counts[base + n] -= b;
        if (value > bestValue) {
            bestValue = value;
            best = face;
        }
    }
    return best;
}

function place(state, turn, face, a, b) {
    state.counts[face * state.width + turn] += a;
    state.counts[face * state.width + state.n] += b;
}

// この回の残りを1回ぶん打つ
function playOut(state, own, white, from, random, style, hand, whiteHand) {
    const n = state.n;
    let left = 0;
    for (let i = 0; i < n; i++) left += own[i] + white[i];
    let turn = from;
    while (left > 0) {
        if (own[turn] + white[turn] > 0) {
            hand.fill(0);
            whiteHand.fill(0);
            for (let i = 0; i < own[turn]; i++) hand[(random() * SHOPS) | 0]++;
            for (let i = 0; i < white[turn]; i++) whiteHand[(random() * SHOPS) | 0]++;
            const face = choose(state, turn, hand, whiteHand, style);
            place(state, turn, face, hand[face], whiteHand[face]);
            own[turn] -= hand[face];
            white[turn] -= whiteHand[face];
            left -= hand[face] + whiteHand[face];
        }
        turn = (turn + 1) % n;
    }
}

// 回の終わりの盤面の値
function outcome(state, gains, opts) {
    const { n, width, seat } = state;
    gains.fill(0);
    const taken = new Int32Array(n);
    for (let s = 0; s < SHOPS; s++) {
        for (let who = 0; who < n; who++) {
            const got = awardOf(state.counts, s * width, width, state.notes[s], who);
            if (got) {
                gains[who] += got;
                taken[who]++;
            }
        }
    }
    let sum = 0;
    let top = -Infinity;
    for (let i = 0; i < n; i++) {
        if (i === seat) continue;
        // 所持金と札の数（同じ金額なら札の多い方）
        const value = state.money[i] + gains[i] + (state.cards[i] + taken[i]) / 100;
        sum += value;
        if (value > top) top = value;
    }
    const mine = state.money[seat] + gains[seat] + (state.cards[seat] + taken[seat]) / 100;
    const lead = mine - (top * opts.top + sum / (n - 1) * (1 - opts.top));
    // 最後の回は勝ち負けが大事。途中の回は、ほかの人との金額の差
    if (state.last) return (mine > top ? 1 : mine === top ? 0.5 : 0) + lead * opts.margin;
    return gains[seat] - opts.against * (opts.top * Math.max(...gains.filter((_, i) => i !== seat)) + (1 - opts.top) * (gains.reduce((a, b) => a + b, 0) - gains[seat]) / (n - 1));
}

/*
 * faces：置ける目。own・white：出た目の個数。seed を同じにすると同じ結果
 * どの目も同じ乱数の並びで試し、残りの回数は上位の目に使う（回数で打ち切る）
 */
export function searchFace(game, seat, faces, own, white, seed, opts, makeRandom) {
    const base = fromGame(game, seat);
    const n = base.n;
    const style = { rival: opts.rival, keep: opts.keep };
    const hand = new Int32Array(SHOPS);
    const whiteHand = new Int32Array(SHOPS);
    const gains = new Array(n);
    const work = { ...base, counts: new Int32Array(base.counts.length) };
    const moves = faces.map(face => ({ face, total: 0, count: 0 }));
    const dice = base.own.reduce((a, b) => a + b, 0) + base.white.reduce((a, b) => a + b, 0);
    const budget = opts.budget / (dice + 8);
    const run = (list, from, trials) => {
        for (let t = from; t < from + trials; t++) {
            for (const move of list) {
                const random = makeRandom((seed + Math.imul(t, 0x9E3779B1)) >>> 0);
                work.counts.set(base.counts);
                const left = base.own.slice();
                const leftWhite = base.white.slice();
                place(work, seat, move.face, own[move.face], white[move.face]);
                left[seat] -= own[move.face];
                leftWhite[seat] -= white[move.face];
                playOut(work, left, leftWhite, (seat + 1) % n, random, style, hand, whiteHand);
                move.total += outcome(work, gains, opts);
                move.count++;
            }
        }
    };
    const mean = (m) => m.total / m.count;
    const first = Math.max(16, Math.floor(budget * 0.5 / moves.length));
    run(moves, 0, first);
    const top = [...moves].sort((a, b) => mean(b) - mean(a)).slice(0, 2);
    run(top, first, Math.floor(budget * 0.25));
    return top.reduce((a, b) => (mean(b) > mean(a) ? b : a)).face;
}
