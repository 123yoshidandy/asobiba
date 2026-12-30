// つよい CPU の読み：見えた札から残りの札を数え、山の並びを何通りも作って、手ごとに終局まで試し打ちする
// 受け取るのは、その席のビューだけ（本当の山札の並びは使わない）

import { SCORE_TABLES, ROW_LIMIT, CARDS_PER_COLOR, JOKERS, PLUS2_CARDS, LAST_ROUND_DEPTH, JOKER, PLUS2 } from './game.js';

const WILD = 7;
const BONUS = 8;

// 集めた札の点（点の多い3色を足し、ほかの色を引く。ジョーカーはいちばん点が増える色に足す）
function scoreOf(p, ncolors, points) {
    if (points !== SCORE_TABLES.brown) return anyScore(p, ncolors, points);
    // ふつうの面は枚数が多いほど点の増え方も大きいので、多い色から順に6枚までジョーカーを足せばよい
    const counts = p.counts;
    let a = 0;
    let b = 0;
    let c = 0;
    let sum = 0;
    for (let i = 0; i < ncolors; i++) {
        const n = counts[i];
        sum += points[n < 6 ? n : 6];
        if (n > a) {
            c = b;
            b = a;
            a = n;
        } else if (n > b) {
            c = b;
            b = n;
        } else if (n > c) c = n;
    }
    let jokers = p.jokers;
    let top = 0;
    let rest = sum;
    for (let k = 0; k < 3; k++) {
        const n = k === 0 ? a : k === 1 ? b : c;
        rest -= points[n < 6 ? n : 6];
        const add = n < 6 ? Math.min(jokers, 6 - n) : 0;
        jokers -= add;
        top += points[n + add < 6 ? n + add : 6];
    }
    return top - rest + p.plus2 * 2;
}

// 灰色の面：ジョーカーを1枚ずつ、点がいちばんよくなる色に足す
function anyScore(p, ncolors, points) {
    const counts = p.counts;
    const added = [];
    let total = evaluateCounts(counts, ncolors, points);
    for (let j = 0; j < p.jokers; j++) {
        let best = 0;
        total = -Infinity;
        for (let c = 0; c < ncolors; c++) {
            counts[c]++;
            const s = evaluateCounts(counts, ncolors, points);
            counts[c]--;
            if (s > total) {
                total = s;
                best = c;
            }
        }
        counts[best]++;
        added.push(best);
    }
    for (const c of added) counts[c]--;
    return total + p.plus2 * 2;
}

// 点の多い3色を足し、ほかの色を引く
function evaluateCounts(counts, ncolors, points) {
    let a = 0;
    let b = 0;
    let c = 0;
    let sum = 0;
    for (let i = 0; i < ncolors; i++) {
        const v = points[counts[i] < 6 ? counts[i] : 6];
        sum += v;
        if (v > a) {
            c = b;
            b = a;
            a = v;
        } else if (v > b) {
            c = b;
            b = v;
        } else if (v > c) c = v;
    }
    return 2 * (a + b + c) - sum;
}

function addCard(p, card, d) {
    if (card === WILD) p.jokers += d;
    else if (card === BONUS) p.plus2 += d;
    else p.counts[card] += d;
}

// 列の札（と extra）を足したあとの点
function scoreWith(sim, p, cards, extra) {
    for (const card of cards) addCard(p, card, 1);
    if (extra !== undefined) addCard(p, extra, 1);
    const after = scoreOf(p, sim.ncolors, sim.points);
    for (const card of cards) addCard(p, card, -1);
    if (extra !== undefined) addCard(p, extra, -1);
    return after;
}

function fromView(view) {
    const index = new Map(view.colors.map((c, i) => [c, i]));
    const code = (card) => (card === JOKER ? WILD : card === PLUS2 ? BONUS : index.get(card));
    const sim = {
        ncolors: view.colors.length,
        points: SCORE_TABLES[view.table],
        players: view.players.map(p => ({ counts: view.colors.map(c => p.counts[c]), jokers: p.jokers, plus2: p.plus2, took: p.took })),
        rows: view.rows.map(r => ({ cards: r.cards.map(code), taken: r.taken })),
        current: view.current,
        pending: view.pending === null ? undefined : code(view.pending),
        lastRound: view.lastRound,
        over: false
    };
    // 残りの札 ＝ 全部の札から、だれかが集めた札・列の札・引いた札を除いたもの
    const left = [...view.colors.map(() => CARDS_PER_COLOR), 0];
    left[WILD] = JOKERS;
    left[BONUS] = PLUS2_CARDS;
    for (const p of sim.players) {
        p.counts.forEach((n, c) => { left[c] -= n; });
        left[WILD] -= p.jokers;
        left[BONUS] -= p.plus2;
    }
    for (const row of sim.rows) if (!row.taken) for (const card of row.cards) left[card]--;
    if (sim.pending !== undefined) left[sim.pending]--;
    const unseen = [];
    left.forEach((n, card) => { for (let i = 0; i < n; i++) unseen.push(card); });
    // 「最後のラウンド」の札は、下から15枚の上にある（残りの枚数から分かる）
    sim.beforeLast = view.lastRound ? Infinity : view.deckCount - LAST_ROUND_DEPTH - 1;
    return { sim, unseen };
}

const copy = (sim) => ({
    ...sim,
    players: sim.players.map(p => ({ counts: p.counts.slice(), jokers: p.jokers, plus2: p.plus2, took: p.took })),
    rows: sim.rows.map(r => ({ cards: r.cards.slice(), taken: r.taken }))
});

function nextTurn(sim, seat) {
    const n = sim.players.length;
    for (let i = 1; i <= n; i++) {
        const next = (seat + i) % n;
        if (!sim.players[next].took) {
            sim.current = next;
            return;
        }
    }
}

// move：-1 は引く、0 以上は列の番号（置く番なら置く、そうでなければ取る）
function apply(sim, move, deck) {
    const seat = sim.current;
    if (move < 0) {
        if (sim.drawn === sim.beforeLast) sim.lastRound = true;
        sim.pending = deck[sim.drawn++];
        return;
    }
    const row = sim.rows[move];
    if (sim.pending !== undefined) {
        row.cards.push(sim.pending);
        sim.pending = undefined;
        nextTurn(sim, seat);
        return;
    }
    const player = sim.players[seat];
    for (const card of row.cards) addCard(player, card, 1);
    row.taken = true;
    player.took = true;
    if (!sim.players.every(p => p.took)) {
        nextTurn(sim, seat);
    } else if (sim.lastRound) {
        sim.over = true;
    } else {
        for (const r of sim.rows) {
            r.cards.length = 0;
            r.taken = false;
        }
        for (const p of sim.players) p.took = false;
    }
}

// 試し打ちの手：得の大きい列に置き、十分に得な列があれば取る（少しだけぶれる）
function policy(sim, random, opts) {
    const seat = sim.current;
    const me = sim.players[seat];
    let best = -1;
    let bestScore = -Infinity;
    if (sim.pending !== undefined) {
        for (let i = 0; i < sim.rows.length; i++) {
            const row = sim.rows[i];
            if (row.taken || row.cards.length >= ROW_LIMIT) continue;
            const mine = scoreWith(sim, me, row.cards, sim.pending) - scoreWith(sim, me, row.cards);
            let theirs = -Infinity;
            for (let s = 0; s < sim.players.length; s++) {
                const p = sim.players[s];
                if (s === seat || p.took) continue;
                const v = scoreWith(sim, p, row.cards, sim.pending) - scoreWith(sim, p, row.cards);
                if (v > theirs) theirs = v;
            }
            const score = mine - (theirs === -Infinity ? 0 : theirs * opts.rival) + random() * opts.jitter;
            if (score > bestScore) {
                bestScore = score;
                best = i;
            }
        }
        return best;
    }
    const now = scoreOf(me, sim.ncolors, sim.points);
    let open = false;
    let active = 0;
    for (const p of sim.players) if (!p.took) active++;
    for (let i = 0; i < sim.rows.length; i++) {
        const row = sim.rows[i];
        if (row.taken) continue;
        if (row.cards.length < ROW_LIMIT) open = true;
        if (!row.cards.length) continue;
        const score = scoreWith(sim, me, row.cards) - now + (row.cards.length >= ROW_LIMIT ? 1.5 : 0) - opts.takeLine + random() * opts.jitter;
        if (score > bestScore) {
            bestScore = score;
            best = i;
        }
    }
    if (open && (best < 0 || bestScore < (active === 1 ? 0.5 : 0))) return -1;
    return best;
}

function outcome(sim, seat, margin) {
    const scores = sim.players.map(p => scoreOf(p, sim.ncolors, sim.points));
    const mine = scores[seat];
    let top = -Infinity;
    let others = 0;
    scores.forEach((s, i) => {
        if (i === seat) return;
        if (s > top) top = s;
        others += s;
    });
    const share = mine > top ? 1 : mine < top ? 0 : 1 / scores.filter(s => s === mine).length;
    return share + margin * (mine - (top + others / (scores.length - 1)) / 2);
}

/*
 * moves：試す手（-1 は引く、0 以上は列の番号）。戻り値は、手ごとの見込み（大きいほどよい）
 * 同じ回では、どの手にも同じ山の並びと同じぶれを使う（手の差だけを比べる）
 * 試し打ちの回数の合計で打ち切る（残りの札が多いほど、1回が長いので回数は少なくなる）
 */
export function searchMoves(view, moves, random, opts, makeRandom) {
    const { sim: base, unseen } = fromView(view);
    const seat = view.you;
    const totals = moves.map(() => 0);
    const samples = Math.max(opts.minSamples, Math.floor(opts.budget[base.players.length] / (moves.length * (unseen.length + 20))));
    const deck = unseen.slice();
    for (let i = 0; i < samples; i++) {
        for (let k = deck.length - 1; k > 0; k--) {
            const j = Math.floor(random() * (k + 1));
            const t = deck[k];
            deck[k] = deck[j];
            deck[j] = t;
        }
        const seed = Math.floor(random() * 4294967296);
        moves.forEach((move, m) => {
            const next = copy(base);
            next.drawn = 0;
            const noise = makeRandom(seed);
            apply(next, move, deck);
            for (let step = 0; step < 600 && !next.over; step++) {
                const chosen = policy(next, noise, opts);
                if (chosen < 0 && next.drawn >= deck.length) break;
                apply(next, chosen, deck);
            }
            totals[m] += outcome(next, seat, opts.margin);
        });
    }
    return totals.map(t => t / samples);
}
