// つよい CPU の読み：伏せたダイスを、宣言の流れに合わせた確率で何通りも振り直し、手ごとにそのラウンドの終わりまで試し打ちする
// 受け取るのは、その席のビューだけ（ほかの人のカップの中は使わない）

import { STAR, DICE_PER_PLAYER, legalBids, position } from './bids.js';

// 盤の順の宣言の一覧（後ろほど上の宣言）
const BIDS = legalBids(null).map(b => ({ qty: b.qty, face: b.face, pos: position(b) }));
const indexOf = (bid) => (bid ? BIDS.findIndex(b => b.qty === bid.qty && b.face === bid.face) : -1);

const MAX_DICE = 6 * DICE_PER_PLAYER;
// TAIL[星か][カップの中の数][要る数] ＝ 要る数以上が合う確率
const TAIL = [1 / 3, 1 / 6].map(p => {
    let row = [1];
    const table = [];
    for (let n = 0; n <= MAX_DICE; n++) {
        const tail = new Array(MAX_DICE + 2).fill(0);
        for (let k = n; k >= 0; k--) tail[k] = tail[k + 1] + row[k];
        table.push(tail);
        const next = new Array(n + 2).fill(0);
        for (let k = 0; k <= n; k++) {
            next[k] += row[k] * (1 - p);
            next[k + 1] += row[k] * p;
        }
        row = next;
    }
    return table;
});

const matching = (counts, face) => (face === STAR ? counts[STAR] : counts[face] + counts[STAR]);
const roll = (random) => 1 + Math.floor(random() * 6);

function outside(sim, seat, face) {
    let known = 0;
    for (let s = 0; s < sim.n; s++) if (s !== seat) known += matching(sim.shown[s], face);
    return known;
}

// seat から見て、宣言が当たっている確率（自分のダイスと見えているダイスは確か。同じ目を宣言した人は多めに読む）
function chance(sim, seat, bid, lean) {
    let known = matching(sim.cup[seat], bid.face) + matching(sim.shown[seat], bid.face) + outside(sim, seat, bid.face);
    let unknown = 0;
    let hint = 0;
    for (let s = 0; s < sim.n; s++) {
        if (s === seat) continue;
        unknown += sim.hidden[s];
        if (sim.said[s] & (1 << bid.face)) hint += Math.min(1.5, 0.3 * sim.hidden[s]) * lean;
    }
    const need = Math.ceil(bid.qty - known - Math.min(hint, 2));
    if (need <= 0) return 1;
    if (need > unknown) return 0;
    return TAIL[bid.face === STAR ? 1 : 0][unknown][need];
}

// 合うダイスを見せて、残りを振り直す（1個はカップに残す）
function reveal(sim, seat, face, random) {
    const cup = sim.cup[seat];
    const hit = matching(cup, face);
    if (!hit || sim.hidden[seat] - hit < 1) return false;
    const faces = face === STAR ? [STAR] : [face, STAR];
    for (const v of faces) {
        sim.shown[seat][v] += cup[v];
        cup[v] = 0;
    }
    sim.hidden[seat] -= hit;
    cup.fill(0);
    for (let i = 0; i < sim.hidden[seat]; i++) cup[roll(random)]++;
    return true;
}

function nextSeat(sim, seat) {
    for (let k = 1; k <= sim.n; k++) {
        const s = (seat + k) % sim.n;
        if (sim.dice[s]) return s;
    }
    return seat;
}

function bidMove(sim, index, show, random) {
    const seat = sim.turn;
    const face = BIDS[index].face;
    sim.bid = index;
    sim.bidder = seat;
    // 振り直した人の、それまでの宣言は、今のカップの中の手がかりにならない
    if (show && reveal(sim, seat, face, random)) sim.said[seat] = 0;
    else sim.said[seat] |= 1 << face;
    sim.turn = nextSeat(sim, seat);
}

// 疑いやすい相手の見立て。[当たる確率がこれ未満なら疑う, 見る前の重み]。0 は、ふだんの打ち方
const KINDS = [[0, 0.8], [0.55, 0.1], [0.7, 0.1]];
const USUAL_LINE = 0.35;

// これまでの疑い方（reads の1席分）から、KINDS のそれぞれらしさを出す。見えた回数が少ないうちは、ふだんの打ち方に寄る
export function kindWeights(seen) {
    const weights = KINDS.map(([line, prior]) => {
        let w = prior;
        for (const [p, doubted] of seen) {
            const q = Math.min(0.97, Math.max(0.03, 1 / (1 + Math.exp((p - (line || USUAL_LINE)) / 0.1))));
            w *= doubted ? q : 1 - q;
        }
        return w;
    });
    const total = weights.reduce((a, b) => a + b, 0);
    return weights.map(w => w / total);
}

function pickLine(weights, at) {
    let k = 0;
    while (k < weights.length - 1 && at >= weights[k]) at -= weights[k++];
    return KINDS[k][0];
}

// 試し打ちの中の手。-1 は疑う。そうでなければ宣言の番号
function policy(sim, random, style) {
    const seat = sim.turn;
    const current = sim.bid;
    let best = -1;
    let bestScore = -Infinity;
    let bestChance = 0;
    const bluffing = random() < style.bluff;
    let bluff = -1;
    let bluffScore = -Infinity;
    let bluffChance = 0;
    // 目ごとに、いちばん低い上げと、その次だけを比べる（当たる確率は、数が大きいほど下がる）
    const seen = [0, 0, 0, 0, 0, 0, 0];
    const limit = current < 0 ? Infinity : BIDS[current].pos + 6;
    for (let i = current + 1; i < BIDS.length && BIDS[i].pos <= limit; i++) {
        const bid = BIDS[i];
        if (current >= 0 && seen[bid.face] >= 2) continue;
        seen[bid.face]++;
        const p = chance(sim, seat, bid, style.lean);
        let score;
        if (current >= 0) score = p - (bid.pos - BIDS[current].pos) * 0.03 + random() * style.noise;
        else {
            if (p < 0.3 && bid.qty > 2) continue;
            score = (p >= style.open ? bid.qty * 0.1 + p : p - 1) + random() * style.noise;
        }
        if (score > bestScore) {
            bestScore = score;
            best = i;
            bestChance = p;
        }
        if (bluffing && score > bluffScore && p >= 0.35 && !matching(sim.cup[seat], bid.face) && !matching(sim.shown[seat], bid.face)) {
            bluffScore = score;
            bluff = i;
            bluffChance = p;
        }
    }
    if (current >= 0) {
        if (bluff >= 0) {
            best = bluff;
            bestChance = bluffChance;
        }
        if (best < 0) return -1;
        const p = chance(sim, seat, BIDS[current], style.lean);
        if (style.line ? p < style.line : 1 - p > bestChance + style.doubt) return -1;
    }
    sim.show = sim.reroll && bestChance < style.reveal;
    return best;
}

// 疑った結果の、残りのダイスの数
function settle(sim) {
    const bid = BIDS[sim.bid];
    let count = 0;
    for (let s = 0; s < sim.n; s++) count += matching(sim.cup[s], bid.face) + matching(sim.shown[s], bid.face);
    const dice = sim.dice.slice();
    const lose = (s, n) => { dice[s] = Math.max(0, dice[s] - n); };
    if (count < bid.qty) lose(sim.bidder, sim.lossOne ? 1 : bid.qty - count);
    else if (count > bid.qty) lose(sim.turn, sim.lossOne ? 1 : count - bid.qty);
    else if (sim.lossOne) lose(sim.turn, 1);
    else for (let s = 0; s < sim.n; s++) if (s !== sim.bidder && dice[s]) lose(s, 1);
    return dice;
}

// 残りのダイスの数から見た、seat の勝ちやすさ
function value(dice, seat, power) {
    if (!dice[seat]) return 0;
    let total = 0;
    for (const d of dice) if (d) total += d ** power;
    return dice[seat] ** power / total;
}

function fromView(view) {
    const n = view.players.length;
    const me = view.players[view.you];
    const counts = (values) => {
        const c = [0, 0, 0, 0, 0, 0, 0];
        for (const v of values) c[v]++;
        return c;
    };
    const said = new Array(n).fill(0);
    for (const h of view.history) {
        if (h.reroll) said[h.seat] = 0;
        else said[h.seat] |= 1 << h.face;
    }
    return {
        n,
        lossOne: view.options.lossOne,
        reroll: view.options.reroll,
        dice: view.players.map(p => p.count),
        hidden: view.players.map(p => p.hidden),
        shown: view.players.map(p => counts(p.shown)),
        cup: view.players.map(p => (p.id === view.you ? counts(me.dice.filter(d => !d.shown).map(d => d.value)) : counts([]))),
        said,
        bid: indexOf(view.bid),
        bidder: view.bid?.seat ?? null,
        turn: view.you
    };
}

const copy = (sim) => ({
    ...sim,
    hidden: sim.hidden.slice(),
    shown: sim.shown.map(c => c.slice()),
    cup: sim.cup.map(c => c.slice()),
    said: sim.said.slice()
});

// ほかの人のカップを、宣言した目が出やすいように振る。trust はその強さ（1 なら手がかりを使わない）
function deal(base, seat, random, trust) {
    const sim = copy(base);
    for (let s = 0; s < sim.n; s++) {
        if (s === seat) continue;
        const weight = [0, 1, 1, 1, 1, 1, 1];
        for (let face = 1; face <= STAR; face++) {
            if (!(sim.said[s] & (1 << face))) continue;
            weight[face] *= trust;
            if (face !== STAR) weight[STAR] *= Math.sqrt(trust);
        }
        const total = weight[1] + weight[2] + weight[3] + weight[4] + weight[5] + weight[6];
        for (let i = 0; i < sim.hidden[s]; i++) {
            let at = random() * total;
            let v = 1;
            while (v < 6 && at >= weight[v]) at -= weight[v++];
            sim.cup[s][v]++;
        }
    }
    return sim;
}

// move（index は宣言の番号で、-1 は疑う。show は見せて振り直す）のあと、ラウンドの終わりまで打った値
function playRound(world, move, seed, makeRandom, opts, kinds) {
    const sim = copy(world);
    const seat = sim.turn;
    const random = makeRandom(seed);
    // 打ち手の癖は回ごとに変える（決まった相手に合わせすぎないように）
    const styles = sim.dice.map((_, s) => ({
        line: kinds[s] ? pickLine(kinds[s], random()) : 0,
        lean: 0.3 + random() * 1.1, doubt: random() * 0.16, reveal: 0.35 + random() * 0.35,
        noise: opts.noise, bluff: opts.bluff, open: 0.62
    }));
    if (move.index >= 0) bidMove(sim, move.index, move.show, random);
    let chosen = move.index < 0 ? -1 : 0;
    for (let step = 0; step < 80 && chosen >= 0; step++) {
        chosen = policy(sim, random, styles[sim.turn]);
        if (chosen >= 0) bidMove(sim, chosen, sim.show, random);
    }
    return value(settle(sim), seat, opts.power);
}

// 試す手：疑う・当たりやすい順の宣言（と、合うダイスを見せる形）
function candidates(base, opts) {
    const seat = base.turn;
    const current = base.bid;
    const list = [];
    const limit = (current < 0 ? 0 : BIDS[current].pos) + (current < 0 ? 30 : 8);
    for (let i = current + 1; i < BIDS.length && BIDS[i].pos <= limit; i++) {
        const p = chance(base, seat, BIDS[i], 0.6);
        const rank = current < 0 ? (p >= 0.5 ? BIDS[i].qty * 0.1 + p : p - 1) : p - (BIDS[i].pos - BIDS[current].pos) * 0.02;
        list.push({ index: i, show: false, p, rank });
    }
    list.sort((a, b) => b.rank - a.rank);
    const moves = list.slice(0, opts.bids);
    if (base.reroll) {
        for (const move of moves.slice()) {
            const hit = matching(base.cup[seat], BIDS[move.index].face);
            if (hit && base.hidden[seat] - hit >= 1) moves.push({ ...move, show: true });
        }
    }
    if (current >= 0) moves.push({ index: -1, show: false });
    return moves;
}

/*
 * 戻り値：{ index, show }（index は宣言の番号で、-1 は疑う）を、盤の宣言に直したもの（疑うときは null）
 * 同じ回では、どの手にも同じカップの中と同じ乱数を使う。試し打ちの回数の合計で打ち切る
 */
export function searchMove(view, random, opts, makeRandom, reads = []) {
    const base = fromView(view);
    const kinds = view.players.map((p, s) => (s === view.you ? null : kindWeights(reads[s] ?? [])));
    const moves = candidates(base, opts).map(m => ({ ...m, total: 0, count: 0 }));
    const run = (list, samples) => {
        for (let i = 0; i < samples; i++) {
            const world = deal(base, view.you, random, opts.trust[i % opts.trust.length]);
            const seed = Math.floor(random() * 4294967296);
            for (const move of list) {
                move.total += playRound(world, move, seed, makeRandom, opts, kinds);
                move.count++;
            }
        }
    };
    const mean = (m) => m.total / m.count;
    // まず全部の手を同じ回数だけ試し、残りの回数は上位の手に使う
    run(moves, Math.max(8, Math.floor(opts.budget * 0.5 / moves.length)));
    const top = [...moves].sort((a, b) => mean(b) - mean(a)).slice(0, 3);
    run(top, Math.floor(opts.budget * 0.5 / top.length));
    const best = top.reduce((a, b) => (mean(b) > mean(a) ? b : a));
    if (best.index < 0) return null;
    const { qty, face } = BIDS[best.index];
    return { qty, face, show: best.show };
}
