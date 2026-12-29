/**
 * つよいの読み：見えない山札とほかの人のチップを何度も決め直し、取る・回すのそれぞれを最後まで打って比べる。
 * 本当の山札・除いた札・ほかの人のチップは使わない。回数で打ち切る
 */

import { LOWEST, HIGHEST } from './game.js';

// 持っている札の印（has[数] が 1）に card を足したときに、カードの失点が増える数
const added = (has, card) => (has[card - 1] ? 0 : card) - (has[card + 1] ? card + 1 : 0);

// 読みの中の打ち方：取るなら true
function takes(s, seat, random, options) {
    const chips = s.chips[seat];
    if (chips === 0) return true;
    const card = s.card;
    const mine = added(s.has[seat], card);
    const cost = mine - s.pot;
    const n = s.chips.length;
    let wanted = false;
    for (let p = 0; p < n && !wanted; p++) if (p !== seat && added(s.has[p], card) <= 1) wanted = true;
    if (mine <= 1 && !wanted && chips >= 3 && s.left > 0 && card - (s.pot + n - 1) > options.margin) return false;
    let limit = options.base + options.scarcity * Math.max(0, 6 - chips);
    if (wanted && mine < card) limit += options.deny;
    return cost <= limit + (random() * 2 - 1) * options.noise;
}

// 取る・回すを1つ当てる
function step(s, take) {
    const seat = s.turn;
    if (!take) {
        s.chips[seat]--;
        s.pot++;
        s.turn = (seat + 1) % s.chips.length;
        return;
    }
    s.points[seat] += added(s.has[seat], s.card);
    s.has[seat][s.card] = 1;
    s.chips[seat] += s.pot;
    s.pot = 0;
    if (s.left === 0) s.over = true;
    else s.card = s.deck[--s.left];
}

// me の勝ちの取り分（同点なら分ける）に、点の差を少し足す
function outcome(s, me, options) {
    const score = (p) => s.points[p] - s.chips[p];
    const mine = score(me);
    let best = Infinity;
    for (let p = 0; p < s.chips.length; p++) if (p !== me) best = Math.min(best, score(p));
    let same = 1;
    for (let p = 0; p < s.chips.length; p++) if (p !== me && score(p) === mine) same++;
    return (mine < best ? 1 : mine === best ? 1 / same : 0) + options.margins * (best - mine);
}

/** 取るほうがよければ true。bonus は、下の決め方が取る（+）か回す（−）かで足す点 */
export function choose(view, bonus, random, options) {
    const me = view.you;
    const n = view.players.length;
    const has = view.players.map(p => {
        const list = new Uint8Array(HIGHEST + 2);
        p.cards.forEach(card => { list[card] = 1; });
        return list;
    });
    const seen = new Set([view.current, ...view.players.flatMap(p => p.cards)]);
    const unseen = [];
    for (let card = LOWEST; card <= HIGHEST; card++) if (!seen.has(card)) unseen.push(card);
    // ほかの人のチップは伏せられているので、合計（全部 − 自分 − 場）をばらつかせて分ける
    const hidden = view.startChips * n - view.players[me].chips - view.pot;
    let total = 0;
    for (let w = 0; w < options.rollouts; w++) {
        for (let i = unseen.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            const t = unseen[i]; unseen[i] = unseen[j]; unseen[j] = t;
        }
        const chips = Array(n).fill(0);
        chips[me] = view.players[me].chips;
        const share = Math.floor(hidden / (n - 1));
        let rest = hidden - share * (n - 1);
        for (let p = 0; p < n; p++) if (p !== me) chips[p] = share + (rest-- > 0 ? 1 : 0);
        for (let k = 0; k < n; k++) {
            const a = Math.floor(random() * n);
            const b = Math.floor(random() * n);
            if (a === me || b === me || a === b) continue;
            const move = Math.floor(random() * (Math.min(chips[a], options.spread) + 1));
            chips[a] -= move;
            chips[b] += move;
        }
        const seed = Math.floor(random() * 4294967296) >>> 0;
        for (const first of [true, false]) {
            let x = seed || 1;
            const rng = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
            const s = {
                has: has.map(h => h.slice()), chips: chips.slice(), points: view.players.map(p => p.cardPoints),
                deck: unseen, left: view.deckCount, card: view.current, pot: view.pot, turn: me, over: false
            };
            step(s, first);
            for (let i = 0; i < 2000 && !s.over; i++) step(s, takes(s, s.turn, rng, options));
            total += (first ? 1 : -1) * outcome(s, me, options);
        }
    }
    return total / options.rollouts + bonus > 0;
}
