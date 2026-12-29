/**
 * つよいの読み：見えていない札（ほかの人の手札の分からない分・下の札・山札）を何度も配り直し、
 * 候補の手ごとに、だれかが上がるまで打って比べる。本当の並びは使わない。回数で打ち切る
 * 札の勝ち負けに印は関係ないので、数字（0＝2 … 8＝10 … 12＝A）だけで持つ
 */

import { RANKS, HAND_SIZE, rankOf } from './game.js';
import { unseenCards } from './game-view.js';

const TWO = 0;
const TEN = RANKS.indexOf('T');
const toRank = (card) => RANKS.indexOf(rankOf(card));
const fits = (r, top) => r === TWO || r === TEN || top === TWO || top < 0 || r >= top;

function shuffleWith(list, random) {
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
}

const counts = (ranks) => {
    const n = new Array(13).fill(0);
    for (const r of ranks) n[r]++;
    return n;
};

// 読みの中の打ち方：出せるうちのいちばん弱い数字を、持っている分だけ。2・10 は、ほかに出せないときだけ
// （場の札が多ければ 10 で焼却する）。noise の割合は、出せる数字からでたらめに
function choose(have, top, size, random, noise) {
    let low = -1;
    let seen = 0;
    let any = -1;
    for (let r = 1; r < 13; r++) {
        if (r === TEN || !have[r] || !fits(r, top)) continue;
        if (low < 0) low = r;
        if (random() * ++seen < 1) any = r;
    }
    if (noise && random() < noise) {
        const list = [];
        for (let r = 0; r < 13; r++) if (have[r] && fits(r, top)) list.push(r);
        return list.length ? list[Math.floor(random() * list.length)] : -1;
    }
    if (low >= 0) return low;
    if (have[TEN] && (size >= 4 || !have[TWO])) return TEN;
    return have[TWO] ? TWO : -1;
}

const next = (s) => { s.turn = (s.turn + 1) % s.players.length; };

function takePile(s, p) {
    for (const r of s.pile) p.hand[r]++;
    p.held += s.pile.length;
    s.pile.length = 0;
    next(s);
}

function afterPlay(s, p) {
    while (p.held < HAND_SIZE && s.draw.length) {
        p.hand[s.draw.pop()]++;
        p.held++;
    }
    if (!p.held && !p.up.length && !p.down.length) { s.winner = s.turn; return; }
    const top = s.pile[s.pile.length - 1];
    let run = 1;
    while (run < s.pile.length && s.pile[s.pile.length - 1 - run] === top) run++;
    if (top === TEN || run >= 4) s.pile.length = 0; // 焼却して、同じ人がもう一度出す
    else next(s);
}

// 手札か上の札から、数字 r を k 枚出す
function playRank(s, p, r, k) {
    if (p.held) {
        p.hand[r] -= k;
        p.held -= k;
    } else {
        for (let i = p.up.length - 1, left = k; i >= 0 && left; i--) {
            if (p.up[i] === r) {
                p.up.splice(i, 1);
                left--;
            }
        }
    }
    for (let i = 0; i < k; i++) s.pile.push(r);
    afterPlay(s, p);
}

function step(s, random, noise) {
    const p = s.players[s.turn];
    const top = s.pile.length ? s.pile[s.pile.length - 1] : -1;
    if (!p.held && !p.up.length) {
        const r = p.down.pop();
        s.pile.push(r);
        if (fits(r, top)) afterPlay(s, p);
        else takePile(s, p);
        return;
    }
    const have = p.held ? p.hand : counts(p.up);
    const r = choose(have, top, s.pile.length, random, noise);
    if (r < 0) takePile(s, p);
    else playRank(s, p, r, have[r]);
}

const leftOf = (p) => p.held + p.up.length + p.down.length;

// 上がれたら 1。だれも上がらないうちに打ち切ったら 0。残り枚数の差を少し足す
function valueOf(s, me, scale) {
    let others = 0;
    s.players.forEach((p, i) => { if (i !== me) others += leftOf(p); });
    return (s.winner === me ? 1 : 0) + (others / (s.players.length - 1) - leftOf(s.players[me])) / scale;
}

// plays：候補の手（{ rank, cards }）。見えていない札を配り直して打ち、値打ちの平均を返す
export function evaluate(view, plays, random, { rollouts, noise, scale, steps }) {
    const me = view.you;
    const unseen = unseenCards(view).map(toRank);
    const known = view.players.map((p, seat) => (seat === me ? view.hand : view.known[seat]).map(toRank));
    const pile = view.pile.map(toRank);
    const worlds = Math.max(1, Math.ceil(rollouts / plays.length));
    const total = plays.map(() => 0);
    for (let w = 0; w < worlds; w++) {
        const pool = shuffleWith([...unseen], random);
        const dealt = view.players.map((p, seat) => {
            const hand = [...known[seat], ...pool.splice(0, Math.max(0, p.count - known[seat].length))];
            return { hand, up: p.up.map(toRank), down: pool.splice(0, p.downCount) };
        });
        const draw = pool.slice(0, view.drawCount);
        const seed = Math.floor(random() * 4294967296) >>> 0;
        plays.forEach((play, m) => {
            let x = seed || 1;
            const rng = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
            const s = {
                players: dealt.map(d => ({ hand: counts(d.hand), held: d.hand.length, up: [...d.up], down: [...d.down] })),
                draw: [...draw], pile: [...pile], turn: me, winner: -1
            };
            playRank(s, s.players[me], toRank(play.cards[0]), play.cards.length);
            for (let i = 0; i < steps && s.winner < 0; i++) step(s, rng, noise);
            total[m] += valueOf(s, me, scale);
        });
    }
    return total.map(v => v / worlds);
}
